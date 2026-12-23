import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { HealthSection, StatusRow, sectionStyles } from '@/components/HealthSection';
import { Collapsible } from '@/components/ui/SettingsGroup';
import { MoreInfo } from '@/components/ui/MoreInfo';
import { useAsyncAction } from '@/hooks/useAsyncAction';
import { useHealthReportStore } from '@/store/health_report_store';
import { readDtcs, saveToReport } from '@/services/health_actions';
import { ecuLabel, type DtcReport, type ReportedDtc } from '@/application/services/dtc_service';
import { decodePidData } from '@/services/sensor_reader';
import { DTC_DISCLAIMER, SEVERITY_LABEL, formatValue } from '@/lib/health_view';
import { severityBadge, trafficBadge } from '@/lib/status_badge';
import { DTC_GLOSSARY, dtcNextStep, dtcSummary, sortDtcs } from '@/lib/dtc_advice';
import { faultCountText, groupDtcsByUnit, monitorRows, splitDtcGroups, unitDtcLabel } from '@/lib/unit_dtc_view';
import { colors, fonts, radii, spacing, typography } from '@/theme/tokens';
import { dtcDetailText } from '@/lib/dtc_detail';

function UnitDtcRow({ d, testID }: { d: ReportedDtc; testID: string }): React.JSX.Element {
  return (
    <StatusRow
      testID={testID}
      label={unitDtcLabel(d)}
      detail={`${dtcDetailText(d)} ${SEVERITY_LABEL[d.severity]}.${d.extendedHex ? ` Datos ampliados: ${d.extendedHex}` : ''}`}
      badge={severityBadge(d.severity)}
    />
  );
}

/** SPEC 0063 groups, compacted (SPEC 0076 RF2): units with faults open, faultless and unread in one line each. */
function UnitGroups({ report }: { report: DtcReport }): React.JSX.Element {
  const { withFaults, faultless, unread } = splitDtcGroups(groupDtcsByUnit(report));
  return (
    <View style={styles.groups}>
      {withFaults.map((g) => (
        <Collapsible key={g.key} testID={`health-dtc-unit-${g.key}`} toggleTestID={`health-dtc-unit-${g.key}-toggle`} initiallyOpen icon="warning-outline" title={`${g.title} · ${faultCountText(g)}`}>
          {g.dtcs.map((d) => (
            <UnitDtcRow key={`${d.ecu ?? ''}:${d.udsCode ?? d.code}`} d={d} testID={g.key === 'engine' ? `health-dtc-${d.code}` : `health-dtc-${g.key}-${d.code}`} />
          ))}
        </Collapsible>
      ))}
      {faultless.length > 0 ? (
        <Collapsible testID="health-dtc-faultless" toggleTestID="health-dtc-faultless-toggle" icon="checkmark-circle-outline" title={`Sin averías (${faultless.length})`} subtitle={faultless.map((g) => g.title).join(', ')}>
          {faultless.map((g) => (
            <Text key={g.key} testID={`health-dtc-unit-${g.key}-note`} style={sectionStyles.muted}>
              {`${g.title}: ${g.note ?? ''}`}
            </Text>
          ))}
        </Collapsible>
      ) : null}
      {unread.length > 0 ? (
        <Collapsible testID="health-dtc-unread" toggleTestID="health-dtc-unread-toggle" icon="help-circle-outline" title={`Sin leer (${unread.length})`} subtitle={unread.map((g) => g.title).join(', ')}>
          {unread.map((g) => (
            <Text key={g.key} testID={`health-dtc-unit-${g.key}-note`} style={sectionStyles.muted}>
              {`${g.title}: ${g.note ?? ''}`}
            </Text>
          ))}
        </Collapsible>
      ) : null}
    </View>
  );
}

/**
 * «Averías» (SPEC 0046, 0063; compacted by SPEC 0076). Shows the last read kept in
 * `health_report_store` (this button or Resumen's quick read), so a segment switch keeps it.
 */
export function DtcSection({ connected }: { connected: boolean }): React.JSX.Element {
  const { busy, error, trigger } = useAsyncAction('HealthScreen.dtc', readDtcs, saveToReport.dtc);
  const result = useHealthReportStore((s) => s.dtc);
  const monitors = result?.monitors ? monitorRows(result.monitors) : null;
  const failedMonitors = monitors?.filter((m) => !m.pass).length ?? 0;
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
      {result && result.units !== undefined ? <UnitGroups report={result} /> : null}
      {result && result.units === undefined
        ? sortDtcs(result.dtcs).map((d) => (
            <StatusRow
              key={`${d.ecu ?? ''}:${d.code}`}
              testID={`health-dtc-${d.code}`}
              label={`${d.code} · ${d.status === 'stored' ? 'confirmada' : 'pendiente'}${ecuLabel(d.ecu) ? ` · ${ecuLabel(d.ecu)}` : ''}`}
              detail={`${dtcDetailText(d)} ${SEVERITY_LABEL[d.severity]}.`}
              badge={severityBadge(d.severity)}
            />
          ))
        : null}
      {result?.freezeFrame ? (
        <View style={styles.fold}>
          <Collapsible testID="health-dtc-freeze" toggleTestID="health-dtc-freeze-toggle" icon="snow-outline" title={`Condiciones al registrar ${result.freezeFrame.dtc?.code ?? ''}`.trim()} subtitle="Datos del motor cuando se guardó la avería">
            {result.freezeFrame.values.map((v) => {
              const code = v.pid.toString(16).toUpperCase().padStart(2, '0');
              const decoded = decodePidData(code, v.data);
              return (
                <Text key={v.pid} style={sectionStyles.muted}>
                  {decoded ? `${decoded.name}: ${formatValue(decoded.value, decoded.unit)}` : `PID ${code}: ${v.data.toString('hex')}`}
                </Text>
              );
            })}
          </Collapsible>
        </View>
      ) : null}
      {monitors ? (
        <View style={styles.fold}>
          <Collapsible
            testID="health-monitors"
            toggleTestID="health-monitors-toggle"
            icon="analytics-outline"
            title={`Autodiagnóstico del motor (${monitors.length})`}
            subtitle={monitors.length === 0 ? 'Sin resultados guardados' : failedMonitors > 0 ? `${failedMonitors} ${failedMonitors === 1 ? 'fallida' : 'fallidas'}` : 'Todas correctas'}
          >
            {monitors.length === 0 ? <Text style={sectionStyles.muted}>El motor no tiene resultados guardados.</Text> : null}
            {monitors.map((m) => (
              <StatusRow key={m.key} testID={`health-monitor-${m.key}`} label={m.label} detail={m.detail} badge={trafficBadge(m.pass ? 'green' : 'red')} />
            ))}
          </Collapsible>
        </View>
      ) : null}
      {result && result.dtcs.length > 0 ? (
        <MoreInfo testID="health-dtc-glossary">
          {Object.values(DTC_GLOSSARY).join('\n')}
        </MoreInfo>
      ) : null}
      {result?.errors.map((e) => (
        <Text key={e.mode} style={sectionStyles.error}>
          Modo {e.mode}: {e.error}
        </Text>
      ))}
    </HealthSection>
  );
}

const styles = StyleSheet.create({
  groups: { gap: spacing.sm, marginTop: spacing.md },
  fold: { marginTop: spacing.md },
  advice: { backgroundColor: colors.surface2, borderRadius: radii.sm, padding: spacing.md, marginTop: spacing.md },
  adviceTitle: { color: colors.fg, fontFamily: fonts.display, fontSize: typography.bodyLarge },
  adviceLabel: { color: colors.accent, fontFamily: fonts.mono, fontSize: typography.caption, marginTop: spacing.sm }
});
