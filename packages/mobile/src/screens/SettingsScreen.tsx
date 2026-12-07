import { logWarn } from '@/lib/logger';
import { errorMeta } from '@/lib/error_meta';
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { useDeviceStore } from '@/store/device_store';
import { RecordingSettingsSection } from '@/components/RecordingSettingsSection';
import { VoltageProfileSection } from '@/components/VoltageProfileSection';
import { DidSweepSection } from '@/components/DidSweepSection';
import { useDidSweepStore } from '@/store/did_sweep_store';

const SWEEP_BUSY_MESSAGE = 'Hay una exploración de centralitas en marcha: cancélala antes de detectar sensores.';
import { runDiscovery, LOCAL_VEHICLE_ID } from '@/services/discovery_runner';
import { loadDiscoveryReport, loadDiscoveryReports } from '@/services/discovery_repository';
import { otherEcusSummary } from '@/lib/discovered_code_view';
import { ecuName } from '@/core/constants/ecu_names';
import { copyToClipboard } from '@/services/clipboard';
import { codeLabel, sensorNameForCode, STATUS_LABELS } from '@/lib/discovered_code_view';
import { DiscoveredCode, type CodeStatus } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import type { DidScanProgress } from '@/core/interfaces/uds_did_scanner';
import type { SettingsScreenProps } from '@/navigation/types';
import { colors, spacing, radii, fonts, typography, touch } from '@/theme/tokens';
import { humanizeError } from '@/lib/humanize_error';
import { DRIVING_BLOCKED_MESSAGE } from '@/lib/driving_mode';
import { useDrivingRestricted } from '@/store/driving_store';
import { CopilotToggle } from '@/components/CopilotToggle';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Card } from '@/components/ui/Card';
import { MoreInfo } from '@/components/ui/MoreInfo';
import { Collapsible, Group, ListRow } from '@/components/ui/SettingsGroup';

/** Default target ECU of the single-vehicle app (matches the service's DEFAULT_ECU_ADDRESS). */
const DEFAULT_ECU = '7E0';

/** Status chip color per CodeStatus (Revlink tokens, no raw hex). */
function statusChipColor(status: CodeStatus): string {
  if (status === 'SUPPORTED') return colors.success;
  if (status === 'LOCKED') return colors.warn;
  if (status === 'NEGATIVE') return colors.danger;
  return colors.muted;
}

/** One result row: label + sensor name (if any) + status chip. */
function ResultRow({ code }: { code: DiscoveredCode }): React.JSX.Element {
  const base = `settings-result-${code.kind}-${code.id}`;
  const name = sensorNameForCode(code);
  return (
    <View testID={base} style={styles.resultRow}>
      <Text testID={`${base}-label`} style={styles.resultLabel}>
        {codeLabel(code)}
      </Text>
      {name ? (
        <Text testID={`${base}-name`} style={styles.resultName}>
          {name}
        </Text>
      ) : null}
      <Text testID={`${base}-status`} style={[styles.chip, { color: statusChipColor(code.status) }]}>
        {STATUS_LABELS[code.status]}
      </Text>
    </View>
  );
}

/**
 * Settings screen (SPEC 0028): triggers an on-device discovery of
 * PIDs/DIDs over the active BLE+UDS session (SPEC 0026), shows live
 * progress, a results list and copies the JSON report. Pure presentation over
 * `runDiscovery`/`discovery_repository`; optional `navigation` for tests.
 */
export function SettingsScreen(props?: Partial<SettingsScreenProps>): React.JSX.Element {
  const navigation = props?.navigation;
  const activeSession = useDeviceStore((s) => s.activeSession);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<DidScanProgress | null>(null);
  const [report, setReport] = useState<DiscoveryReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [otherEcus, setOtherEcus] = useState<string | null>(null);
  const driving = useDrivingRestricted(); // SPEC 0060: lifted by co-pilot mode
  const startedRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(
    () => () => {
      isMountedRef.current = false;
    },
    []
  );

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void loadDiscoveryReport(LOCAL_VEHICLE_ID, DEFAULT_ECU).then((r) => {
      if (r && isMountedRef.current) setReport(r);
    });
    void refreshOtherEcus();
  }, []);

  const sweepRunning = useDidSweepStore((s) => s.running);

  const handleDiscover = async (): Promise<void> => {
    if (!activeSession || running) return;
    // SPEC 0065: discovery and the DID sweep both rewrite discovered_codes; never run them together.
    if (sweepRunning) {
      setError(SWEEP_BUSY_MESSAGE);
      return;
    }
    setRunning(true);
    setError(null);
    setProgress(null);
    try {
      const result = await runDiscovery(activeSession, (p) => {
        if (isMountedRef.current) setProgress(p);
      });
      if (isMountedRef.current) setReport(result);
      void refreshOtherEcus();
    } catch (e) {
      logWarn('settings', 'discovery failed', errorMeta(e));
      if (isMountedRef.current) setError(humanizeError(e)); // U4/U7: no technical messages on screen
    } finally {
      if (isMountedRef.current) setRunning(false);
    }
  };

  /** SPEC 0057: the other ECUs' reports are persisted by runDiscovery; summarise them in one line. */
  async function refreshOtherEcus(): Promise<void> {
    const text = otherEcusSummary(await loadDiscoveryReports(LOCAL_VEHICLE_ID));
    if (isMountedRef.current) setOtherEcus(text);
  }

  const handleCopy = (): void => {
    if (report) void copyToClipboard(JSON.stringify(report.toJSON()));
  };


  const discoverDisabled = running || !activeSession || driving;
  const foundCount = report ? report.codes.filter((c) => c.status === 'SUPPORTED').length : 0;

  return (
    <View testID="settings-screen" style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <SectionHeader first icon="bluetooth-outline" title="Adaptador" subtitle="El lector OBD-II que va al coche" />
        <Group>
          <ListRow testID="settings-open-devices" icon="hardware-chip-outline" title="Dispositivos" subtitle="Emparejar y conectar el adaptador" onPress={() => navigation?.navigate('Devices')} />
        </Group>
        <SectionHeader icon="people-outline" title="Modo copiloto" subtitle="Usar toda la app con el coche en marcha" />
        <Card style={styles.cardGap}>
          <CopilotToggle always testID="settings-copilot" />
        </Card>
        <SectionHeader icon="search-outline" title="Sensores de mi coche" subtitle="Qué datos da tu coche. Una vez por coche, sin Internet." />
        <Card style={styles.cardGap}>
        {report ? (
          <View style={styles.summaryRow} accessible accessibilityLabel={foundCount === 1 ? '1 sensor encontrado' : `${foundCount} sensores encontrados`}>
            <Text testID="settings-discovery-count" style={styles.summaryValue}>{foundCount}</Text>
            <Text testID="settings-discovery-summary" style={styles.summary}>
              {foundCount === 1 ? 'sensor encontrado' : 'sensores encontrados'}
            </Text>
          </View>
        ) : null}
        {otherEcus ? (
          <Text testID="settings-other-ecus" style={styles.note}>
            {otherEcus}
          </Text>
        ) : null}
        <PressableScale
          testID="settings-discover-button"
          accessibilityRole="button"
          accessibilityState={{ disabled: discoverDisabled, busy: running }}
          disabled={discoverDisabled}
          onPress={() => {
            void handleDiscover();
          }}
          style={[styles.discoverButton, discoverDisabled ? styles.discoverButtonDisabled : null]}
        >
          <Text style={[styles.discoverLabel, discoverDisabled ? styles.labelDisabled : null]}>
            {running ? 'Detectando sensores…' : 'Detectar sensores de mi coche'}
          </Text>
        </PressableScale>
        <MoreInfo testID="settings-discover-info">
          Pregunta a tu coche qué datos puede dar (temperatura, batería, revoluciones...). Tarda unos minutos y se hace en el móvil, sin Internet.
        </MoreInfo>
        {!activeSession ? (
          <Text testID="settings-no-connection-note" style={styles.note}>
            Conecta el adaptador primero.
          </Text>
        ) : null}
        {driving ? (
          <Text testID="settings-driving-note" style={styles.note}>
            {DRIVING_BLOCKED_MESSAGE}
          </Text>
        ) : null}
        {running && progress ? (
          <View testID="settings-progress" style={styles.progress}>
            <Text testID="settings-progress-label" style={styles.progressLabel}>
              {/* SPEC 0057: the counter restarts per ECU; name the ECU once past the engine. */}
              {`${progress.ecuAddress ? `${ecuName(progress.ecuAddress)}: ` : ''}Revisados ${progress.scanned} de ${progress.total} · ${progress.found} encontrados`}
            </Text>
          </View>
        ) : null}
        {error ? (
          <Text testID="settings-error" style={styles.error}>
            {error}
          </Text>
        ) : null}
        </Card>
        <SectionHeader icon="radio-button-on-outline" title="Grabación y demo" subtitle="Grabar sesiones y probar sin adaptador" />
        <RecordingSettingsSection />
        <SectionHeader icon="options-outline" title="Más opciones" subtitle="Detalle técnico, plegado" />
        <Collapsible toggleTestID="settings-advanced-toggle" testID="settings-advanced" icon="construct-outline" title="Opciones avanzadas" subtitle="Sistema de carga, exploración, lista de códigos">
            <Text style={styles.advancedNote}>No hace falta para usar la app.</Text>
            <VoltageProfileSection />
            <DidSweepSection discoveryRunning={running} />
            {report ? (
              <View testID="settings-results-list" style={styles.results}>
                <Text style={styles.advancedNote}>Códigos revisados en la centralita de motor (7E0)</Text>
                {report.codes.map((code) => (
                  <ResultRow key={code.identityKey()} code={code} />
                ))}
              </View>
            ) : null}
            {report ? (
              <PressableScale testID="settings-copy-button" accessibilityRole="button" onPress={handleCopy} style={styles.copyButton}>
                <Text style={styles.copyLabel}>Copiar lista de códigos (JSON)</Text>
              </PressableScale>
            ) : null}
        </Collapsible>
        <View style={styles.cardGapTop}>
          <Collapsible toggleTestID="settings-developer" testID="settings-developer-body" icon="code-slash-outline" title="Desarrollador" subtitle="Registros y Bluetooth manual">
            <ListRow testID="settings-open-logs" icon="document-text-outline" title="Registros de la app" onPress={() => navigation?.navigate('Logs')} />
            <ListRow testID="settings-open-diagnostic" icon="bluetooth-outline" title="Diagnóstico Bluetooth" subtitle="Conexión manual" onPress={() => navigation?.navigate('Diagnostic')} />
          </Collapsible>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  advancedNote: {
    color: colors.muted,
    fontSize: typography.caption,
  },
  summary: {
    color: colors.muted,
    fontSize: typography.body,
  },
  labelDisabled: {
    color: colors.muted,
  },
  screen: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  scroll: {
    padding: spacing.lg,
    paddingTop: spacing.xl,
    paddingBottom: spacing.xxxl,
  },
  cardGap: {
    gap: spacing.md,
  },
  cardGapTop: {
    marginTop: spacing.lg,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.sm,
  },
  summaryValue: {
    color: colors.fg,
    fontFamily: fonts.mono,
    fontSize: typography.value,
  },
  discoverButton: {
    backgroundColor: colors.accentDim,
    borderColor: colors.accentLine,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    padding: spacing.lg,
    alignItems: 'center',
  },
  discoverButtonDisabled: {
    backgroundColor: colors.surface2,
    borderColor: colors.borderStrong,
  },
  discoverLabel: {
    color: colors.accent,
    fontFamily: fonts.display,
    fontSize: typography.body,
  },
  note: {
    color: colors.muted,
    fontSize: typography.caption,
  },
  progress: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.sm,
    padding: spacing.md,
  },
  progressLabel: {
    color: colors.fg,
    fontFamily: fonts.mono,
    fontSize: typography.caption,
  },
  error: {
    color: colors.danger,
    fontSize: typography.body,
  },
  results: {
    gap: spacing.sm,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  resultLabel: {
    color: colors.fg,
    fontFamily: fonts.mono,
    fontSize: typography.caption,
  },
  resultName: {
    flex: 1,
    color: colors.muted,
    fontSize: typography.caption,
  },
  chip: {
    fontFamily: fonts.mono,
    fontSize: typography.caption,
  },
  copyButton: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    minHeight: touch.minTarget,
    justifyContent: 'center',
    alignItems: 'center',
  },
  copyLabel: {
    color: colors.fg,
    fontSize: typography.body,
  },
});
