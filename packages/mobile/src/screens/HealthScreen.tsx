import React from 'react';
import { ScrollView, Text, TextInput, StyleSheet, View } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { FadeIn } from '@/components/ui/FadeIn';
import { useDeviceStore } from '@/store/device_store';
import { HealthSection, StatusRow, sectionStyles } from '@/components/HealthSection';
import type { CarSegment, HealthScreenProps } from '@/navigation/types';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useSegment } from '@/hooks/useSegment';
import { colors, spacing, radii, fonts, typography, touch } from '@/theme/tokens';
import { ecuLabel } from '@/application/services/dtc_service';
import { decodePidData } from '@/services/sensor_reader';
import { DTC_DISCLAIMER, SEVERITY_LABEL, VERDICT_LABEL, formatValue, type Traffic } from '@/lib/health_view';
import { severityBadge, trafficBadge } from '@/lib/status_badge';
import { DTC_GLOSSARY, dtcNextStep, dtcSummary, sortDtcs } from '@/lib/dtc_advice';
import { groupDtcsByUnit, monitorRows, unitDtcLabel } from '@/lib/unit_dtc_view';
import { DRIVING_BLOCKED_MESSAGE } from '@/lib/driving_mode';
import { useDrivingRestricted } from '@/store/driving_store';
import { CopilotToggle } from '@/components/CopilotToggle';
import { USED_CAR_DISCLAIMER } from '@/application/services/used_car_service';
import { HEALTH_CHECK_DISCLAIMER } from '@/application/services/health_check_service';
import { TRIP_DISCLAIMER } from '@/application/services/trip_service';
import { DRIFT_LABEL } from '@/application/services/drift_detection';
import { resetBaseline } from '@/services/baseline_repository';
import { useHealthReportStore } from '@/store/health_report_store';
import { exportHealthReport } from '@/services/report_export';
import { FEATURES } from '@/config/features';
import { PRE_ITV_DISCLAIMER } from '@/application/services/pre_itv_service';
import { checkPreItv, checkUsedCar, loadDrift, readDtcs, saveToReport } from '@/services/health_actions';
import { useAsyncAction } from '@/hooks/useAsyncAction';
import { HEALTH_SAMPLE_COUNT, useHealthCheck } from '@/hooks/useHealthCheck';
import { useTripMonitor } from '@/hooks/useTripMonitor';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { CarSummary } from '@/components/CarSummary';
import { CarUnits } from '@/components/CarUnits';

export { useAsyncAction } from '@/hooks/useAsyncAction';
export { HEALTH_SAMPLE_COUNT, HEALTH_SAMPLE_INTERVAL_MS } from '@/hooks/useHealthCheck';

function DtcSection({ connected }: { connected: boolean }): React.JSX.Element {
  const { busy, result, error, trigger } = useAsyncAction('HealthScreen.dtc', readDtcs, saveToReport.dtc);
  return (
    <HealthSection
      testID="health-dtc"
      title="Averías (DTC)"
      summary="Códigos guardados y pendientes, con qué hacer"
      actionLabel="Leer"
      onAction={trigger}
      busy={busy}
      disabled={!connected}
      disclaimer={DTC_DISCLAIMER}
    >
      {error ? <Text style={sectionStyles.error}>{error}</Text> : null}
      {result && result.dtcs.length === 0 ? (
        <Text testID="health-dtc-none" style={sectionStyles.body}>
          No hay averías registradas ni pendientes.
        </Text>
      ) : null}
      {result && result.dtcs.length > 0 ? (
        <View testID="health-dtc-advice" style={styles.advice}>
          <Text testID="health-dtc-summary" style={styles.adviceTitle}>
            {dtcSummary(result.dtcs)}
          </Text>
          <Text style={styles.adviceLabel}>Qué hago ahora</Text>
          <Text testID="health-dtc-next-step" style={sectionStyles.body}>
            {dtcNextStep(result.dtcs)}
          </Text>
        </View>
      ) : null}
      {result && result.units !== undefined
        ? groupDtcsByUnit(result).map((g) => (
            <View key={g.key} testID={`health-dtc-unit-${g.key}`}>
              <Text style={sectionStyles.subtitle}>{g.title}</Text>
              {g.note ? (
                <Text testID={`health-dtc-unit-${g.key}-note`} style={sectionStyles.muted}>
                  {g.note}
                </Text>
              ) : null}
              {g.dtcs.map((d) => (
                <StatusRow
                  key={`${d.ecu ?? ''}:${d.udsCode ?? d.code}`}
                  testID={g.key === 'engine' ? `health-dtc-${d.code}` : `health-dtc-${g.key}-${d.code}`}
                  label={unitDtcLabel(d)}
                  detail={`${d.description} ${SEVERITY_LABEL[d.severity]}.${d.extendedHex ? ` Datos ampliados: ${d.extendedHex}` : ''}`}
                  badge={severityBadge(d.severity)}
                />
              ))}
            </View>
          ))
        : null}
      {result && result.units === undefined
        ? sortDtcs(result.dtcs).map((d) => (
            <StatusRow
              key={`${d.ecu ?? ''}:${d.code}`}
              testID={`health-dtc-${d.code}`}
              label={`${d.code} · ${d.status === 'stored' ? 'confirmada' : 'pendiente'}${ecuLabel(d.ecu) ? ` · ${ecuLabel(d.ecu)}` : ''}`}
              detail={`${d.description} ${SEVERITY_LABEL[d.severity]}.`}
              badge={severityBadge(d.severity)}
            />
          ))
        : null}
      {result && result.dtcs.length > 0 ? (
        <View testID="health-dtc-glossary">
          {Object.values(DTC_GLOSSARY).map((g) => (
            <Text key={g} style={sectionStyles.muted}>
              {g}
            </Text>
          ))}
        </View>
      ) : null}
      {result?.freezeFrame ? (
        <>
          <Text style={sectionStyles.subtitle}>
            Condiciones al registrar {result.freezeFrame.dtc?.code ?? ''} (freeze frame)
          </Text>
          {result.freezeFrame.values.map((v) => {
            const code = v.pid.toString(16).toUpperCase().padStart(2, '0');
            const decoded = decodePidData(code, v.data);
            return (
              <Text key={v.pid} style={sectionStyles.muted}>
                {decoded ? `${decoded.name}: ${formatValue(decoded.value, decoded.unit)}` : `PID ${code}: ${v.data.toString('hex')}`}
              </Text>
            );
          })}
        </>
      ) : null}
      {result?.monitors ? (
        <View testID="health-monitors">
          <Text style={sectionStyles.subtitle}>Resultados de autodiagnóstico</Text>
          {result.monitors.length === 0 ? <Text style={sectionStyles.muted}>El motor no tiene resultados guardados.</Text> : null}
          {monitorRows(result.monitors).map((m) => (
            <StatusRow
              key={m.key}
              testID={`health-monitor-${m.key}`}
              label={m.label}
              detail={m.detail}
              badge={trafficBadge(m.pass ? 'green' : 'red')}
            />
          ))}
        </View>
      ) : null}
      {result?.errors.map((e) => (
        <Text key={e.mode} style={sectionStyles.error}>
          Modo {e.mode}: {e.error}
        </Text>
      ))}
    </HealthSection>
  );
}

/** Checklist with traffic lights (0047-0049). */
export function CheckList({ prefix, verdict, checks }: {
  prefix: string;
  verdict: Traffic;
  checks: readonly { id: string; traffic: Traffic; message: string; label?: string }[];
}): React.JSX.Element {
  return (
    <FadeIn>
      <StatusRow testID={`${prefix}-verdict`} label={VERDICT_LABEL[verdict]} badge={trafficBadge(verdict)} />
      {checks.map((c) => (
        <StatusRow key={c.id} testID={`${prefix}-${c.id}`} label={c.label ?? c.message} detail={c.label ? c.message : undefined} badge={trafficBadge(c.traffic)} />
      ))}
    </FadeIn>
  );
}

function PreItvSection({ connected }: { connected: boolean }): React.JSX.Element {
  const { busy, result, error, trigger } = useAsyncAction('HealthScreen.preItv', checkPreItv, saveToReport.preItv);
  return (
    <HealthSection testID="health-preitv" title="Pre-ITV" summary="Lo que mira la ITV en la toma OBD" actionLabel="Comprobar" onAction={trigger} busy={busy} disabled={!connected} disclaimer={PRE_ITV_DISCLAIMER}>
      {error ? <Text style={sectionStyles.error}>{error}</Text> : null}
      {result ? <CheckList prefix="health-preitv" verdict={result.verdict} checks={result.checks} /> : null}
    </HealthSection>
  );
}

function UsedCarSection({ connected }: { connected: boolean }): React.JSX.Element {
  const { busy, result, error, trigger } = useAsyncAction('HealthScreen.usedCar', checkUsedCar, saveToReport.usedCar);
  return (
    <HealthSection testID="health-usedcar" title="Revisión de segunda mano" summary="Borrados recientes, monitores y VIN" actionLabel="Revisar" onAction={trigger} busy={busy} disabled={!connected} disclaimer={USED_CAR_DISCLAIMER}>
      {error ? <Text style={sectionStyles.error}>{error}</Text> : null}
      {result ? (
        <>
          <CheckList prefix="health-usedcar" verdict={result.verdict} checks={result.checks} />
          <Text testID="health-usedcar-vin" style={sectionStyles.subtitle}>
            VIN: {result.vin ?? 'no disponible por OBD'}
          </Text>
        </>
      ) : null}
    </HealthSection>
  );
}

/** How the check works: folded into «Más info» next to the disclaimer (UI step 7). */
const HEALTH_CHECK_STEPS =
  'Te iremos diciendo qué hacer en cada paso: primero con el contacto puesto y después con el motor al ralentí. ';

/** SPEC 0049 + U5 — guided step-by-step check; orchestration lives in `useHealthCheck`. */
function HealthCheckSection({ connected, blocked }: { connected: boolean; blocked: boolean }): React.JSX.Element {
  const { busy, progress, step, result, error, notice, start, cancel } = useHealthCheck(connected);
  return (
    <HealthSection testID="health-check" title="Chequeo de salud" summary="Batería, carga, termostato y mezcla en 1 minuto" actionLabel="Empezar" onAction={start} busy={busy} disabled={!connected || blocked} disclaimer={HEALTH_CHECK_STEPS + HEALTH_CHECK_DISCLAIMER}>
      {step ? (
        <View testID="health-check-step" style={[styles.step, step.phase === 'crank' && styles.stepCrank]} accessibilityLiveRegion="assertive">
          <Text testID="health-check-step-title" style={[styles.stepTitle, step.phase === 'crank' && styles.stepTitleCrank]}>
            {step.title}
          </Text>
          <Text style={styles.stepInstruction}>{step.instruction}</Text>
          <Text testID="health-check-countdown" style={styles.countdown}>
            {step.secondsLeft} s
          </Text>
          <View style={styles.progressTrack} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: HEALTH_SAMPLE_COUNT, now: progress ?? 0 }}>
            <View testID="health-check-progress" style={[styles.progressFill, { width: `${Math.round(step.progress * 100)}%` }]} />
          </View>
          <PressableScale testID="health-check-cancel" accessibilityRole="button" onPress={cancel} style={sectionStyles.secondaryButton}>
            <Text style={sectionStyles.secondaryButtonLabel}>Cancelar</Text>
          </PressableScale>
        </View>
      ) : null}
      {notice ? (
        <Text testID="health-check-notice" style={sectionStyles.body}>
          {notice}
        </Text>
      ) : null}
      {error ? <Text style={sectionStyles.error}>{error}</Text> : null}
      {result ? <CheckList prefix="health-check" verdict={result.verdict} checks={result.checks} /> : null}
    </HealthSection>
  );
}

/** SPEC 0051 — trip: route detected at start, one sample (one mutex) every 2 s, cancelable. */
function TripSection({ connected, driving }: { connected: boolean; driving: boolean }): React.JSX.Element {
  const { running, route, instant, totals, error, price, setPrice, start, stop } = useTripMonitor(connected);
  return (
    <HealthSection
      testID="health-trip"
      title="Consumo y coste del trayecto"
      summary="Litros y euros mientras conduces"
      actionLabel={running ? 'Parar' : 'Empezar'}
      onAction={running ? stop : start}
      busy={false}
      disabled={!connected && !running}
      disclaimer={TRIP_DISCLAIMER}
    >
      {driving ? null : (
        <>
          <TextInput
            testID="health-trip-price"
            value={price}
            onChangeText={setPrice}
            keyboardType="decimal-pad"
            style={styles.input}
            accessibilityLabel="Precio del combustible en euros por litro"
          />
          <Text style={sectionStyles.muted}>€/L</Text>
        </>
      )}
      {route ? <Text style={sectionStyles.muted}>Método: {route}</Text> : null}
      {instant ? (
        <Text testID="health-trip-instant" style={sectionStyles.subtitle}>
          Ahora: {instant}
        </Text>
      ) : null}
      {totals ? (
        <Text testID="health-trip-totals" style={sectionStyles.subtitle}>
          {formatValue(totals.km, 'km')} · {formatValue(totals.liters, 'L')} · {formatValue(totals.cost, '€')}
          {totals.avgLPer100Km !== null ? ` · media ${formatValue(totals.avgLPer100Km, 'L/100 km')}` : ''}
        </Text>
      ) : null}
      {error ? <Text style={sectionStyles.error}>{error}</Text> : null}
    </HealthSection>
  );
}

/** SPEC 0052 — drift against the baseline of earlier checks; needs no connection. */
function DriftSection(): React.JSX.Element {
  const { busy, result, error, trigger } = useAsyncAction('HealthScreen.drift', loadDrift, saveToReport.drift);
  return (
    <HealthSection
      testID="health-drift"
      title="Evolución (deriva)"
      summary="Compara con tus chequeos anteriores"
      actionLabel="Analizar"
      onAction={trigger}
      busy={busy}
      disclaimer="Compara cada chequeo de salud con tus chequeos anteriores. Haz el chequeo en condiciones parecidas (motor caliente, ralentí) para que sea comparable."
    >
      {error ? <Text style={sectionStyles.error}>{error}</Text> : null}
      {result?.map((r) => (
        <StatusRow key={r.metric} testID={`health-drift-${r.metric}`} label={DRIFT_LABEL[r.metric]} detail={r.message} badge={trafficBadge(r.traffic)} />
      ))}
      {result ? (
        <PressableScale
          testID="health-drift-reset"
          accessibilityRole="button"
          accessibilityHint="Borra los chequeos guardados; úsalo tras cambiar la batería o reparar algo"
          onPress={() => void resetBaseline().then((ok) => ok && trigger())}
          style={sectionStyles.secondaryButton}
        >
          <Text style={sectionStyles.secondaryButtonLabel}>Empezar la línea base de nuevo</Text>
        </PressableScale>
      ) : null}
    </HealthSection>
  );
}

const exportCurrentReport = (): Promise<void> => exportHealthReport(useHealthReportStore.getState());

/** SPEC 0053 — exports to PDF whatever was checked in this session. */
function ReportSection(): React.JSX.Element {
  
  const { busy, error, trigger } = useAsyncAction('HealthScreen.report', exportCurrentReport);
  return (
    <HealthSection
      testID="health-report"
      title="Informe PDF"
      summary="Lo comprobado en esta sesión"
      actionLabel="Exportar"
      onAction={trigger}
      busy={busy}
      disclaimer="Incluye las comprobaciones hechas en esta sesión, con sus descargos. El VIN sale parcial."
    >
      {error ? <Text style={sectionStyles.error}>{error}</Text> : null}
    </HealthSection>
  );
}

/** SPEC 0072/0075: segments of «Coche», in order (the first, Resumen, is the default). */
export const CAR_SEGMENTS: ReadonlyArray<{ key: CarSegment; label: string }> = [
  { key: 'summary', label: 'Resumen' },
  { key: 'faults', label: 'Averías' },
  { key: 'health', label: 'Salud' },
  { key: 'units', label: 'Centralitas' },
];

/**
 * «Coche» tab (SPEC 0072): connection/driving notices and the co-pilot toggle once at the top,
 * a segmented control, then only the active segment's body (switching unmounts the other).
 */
export function HealthScreen(_props?: Partial<HealthScreenProps>): React.JSX.Element {
  const navigation = _props?.navigation;
  const [segment, select] = useSegment(CAR_SEGMENTS, _props?.route?.params?.segment, navigation?.setParams);
  const connectionStatus = useDeviceStore((s) => s.connectionStatus);
  const connected = connectionStatus === 'connected';
  // P1-17: while driving no new reads are launched nor writes made; the trip continues and can be stopped.
  const driving = useDrivingRestricted(); // SPEC 0060: lifted by co-pilot mode
  const canStart = connected && !driving;

  return (
    <View testID="health-screen" style={[styles.screen, styles.top]}>
      {!connected ? (
        <Text testID="health-disconnected" style={[sectionStyles.body, styles.banner]}>
          Conecta el adaptador para leer el coche.
        </Text>
      ) : null}
      <CopilotToggle testID="health-copilot" />
      {driving ? (
        <Text testID="health-driving" style={[styles.drivingBanner, styles.banner]}>
          {DRIVING_BLOCKED_MESSAGE}
        </Text>
      ) : null}
      <SegmentedControl testID="health-segment" segments={CAR_SEGMENTS} value={segment} onChange={select} />
      <ScrollView testID={`health-body-${segment}`} style={styles.screen} contentContainerStyle={styles.content}>
        {segment === 'summary' ? <CarSummary canStart={canStart} onSelect={select} /> : null}
        {segment === 'faults' ? <DtcSection connected={canStart} /> : null}
        {segment === 'health' ? (
          <>
            <View style={styles.group}>
              <SectionHeader testID="diagnosis-group-health" first icon="pulse-outline" title="Salud del coche" subtitle="Comprobaciones guiadas" />
            </View>
            <HealthCheckSection connected={connected} blocked={driving} />
            {FEATURES.preItv ? <PreItvSection connected={canStart} /> : null}
            <UsedCarSection connected={canStart} />
            <View style={styles.group}>
              <SectionHeader testID="diagnosis-group-tools" icon="analytics-outline" title="Seguimiento e informes" subtitle="Trayecto, evolución y PDF" />
            </View>
            <TripSection connected={connected} driving={driving} />
            <DriftSection />
            <ReportSection />
          </>
        ) : null}
        {segment === 'units' ? <CarUnits onOpenUnit={(address) => navigation?.navigate('UnitDetail', { address })} /> : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  top: { paddingTop: spacing.lg },
  content: { paddingTop: spacing.sm, paddingBottom: spacing.xxxl },
  group: { marginHorizontal: spacing.lg },
  banner: { marginHorizontal: spacing.lg, marginBottom: spacing.md },
  drivingBanner: { color: colors.warn, fontFamily: fonts.body, fontSize: typography.bodyLarge, fontWeight: '600' },
  advice: { backgroundColor: colors.surface2, borderRadius: radii.sm, padding: spacing.md, marginTop: spacing.md },
  adviceTitle: { color: colors.fg, fontFamily: fonts.display, fontSize: typography.bodyLarge },
  adviceLabel: { color: colors.accent, fontFamily: fonts.mono, fontSize: typography.caption, marginTop: spacing.sm },
  step: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radii.md, padding: spacing.lg, marginTop: spacing.md },
  stepCrank: { borderColor: colors.accent, backgroundColor: colors.accentDim },
  stepTitle: { color: colors.fg, fontFamily: fonts.display, fontSize: typography.title },
  stepTitleCrank: { color: colors.accent, fontSize: typography.value },
  stepInstruction: { color: colors.fg, fontFamily: fonts.body, fontSize: typography.bodyLarge, marginTop: spacing.sm },
  countdown: { color: colors.fg, fontFamily: fonts.mono, fontSize: typography.valueLarge, textAlign: 'center', marginTop: spacing.md },
  progressTrack: { height: 8, borderRadius: 4, backgroundColor: colors.surface2, marginTop: spacing.md, overflow: 'hidden' },
  progressFill: { height: 8, backgroundColor: colors.accent },
  input: {
    color: colors.fg,
    borderColor: colors.borderStrong,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: spacing.sm,
    minHeight: touch.minTarget,
    fontSize: typography.body,
    marginTop: spacing.sm,
    width: 110
  }
});
