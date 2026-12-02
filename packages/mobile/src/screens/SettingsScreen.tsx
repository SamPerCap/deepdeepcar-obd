import { logWarn } from '@/lib/logger';
import { errorMeta } from '@/lib/error_meta';
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { useDeviceStore } from '@/store/device_store';
import { RecordingSettingsSection } from '@/components/RecordingSettingsSection';
import { VoltageProfileSection } from '@/components/VoltageProfileSection';
import { runDiscovery, LOCAL_VEHICLE_ID } from '@/services/discovery_runner';
import { loadDiscoveryReport } from '@/services/discovery_repository';
import { copyToClipboard } from '@/services/clipboard';
import { codeLabel, sensorNameForCode, STATUS_LABELS } from '@/lib/discovered_code_view';
import { DiscoveredCode, type CodeStatus } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import type { DidScanProgress } from '@/core/interfaces/uds_did_scanner';
import type { SettingsScreenProps } from '@/navigation/types';
import { colors, spacing, radii, fonts, typography, touch } from '@/theme/tokens';
import { humanizeError } from '@/lib/humanize_error';
import { DRIVING_BLOCKED_MESSAGE } from '@/lib/driving_mode';
import { useDrivingMode } from '@/store/driving_store';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Card } from '@/components/ui/Card';
import { MoreInfo } from '@/components/ui/MoreInfo';
import { Collapsible, Group, ListRow } from '@/components/ui/SettingsGroup';

/** ECU objetivo por defecto de la app mono-vehículo (coincide con DEFAULT_ECU_ADDRESS del servicio). */
const DEFAULT_ECU = '7E0';

/** Color del chip de estado por CodeStatus (tokens Revlink, sin hex crudos). */
function statusChipColor(status: CodeStatus): string {
  if (status === 'SUPPORTED') return colors.success;
  if (status === 'LOCKED') return colors.warn;
  if (status === 'NEGATIVE') return colors.danger;
  return colors.muted;
}

/** Una fila de resultado: etiqueta + nombre de sensor (si hay) + chip de estado. */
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
 * Pantalla de Ajustes (SPEC 0028): dispara un descubrimiento on-device de
 * PIDs/DIDs sobre la sesión BLE+UDS activa (SPEC 0026), muestra progreso en
 * vivo, lista de resultados y copia del reporte JSON. Presentación pura sobre
 * `runDiscovery`/`discovery_repository`; `navigation` opcional para tests.
 */
export function SettingsScreen(props?: Partial<SettingsScreenProps>): React.JSX.Element {
  const navigation = props?.navigation;
  const activeSession = useDeviceStore((s) => s.activeSession);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<DidScanProgress | null>(null);
  const [report, setReport] = useState<DiscoveryReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const driving = useDrivingMode();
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
  }, []);

  const handleDiscover = async (): Promise<void> => {
    if (!activeSession || running) return;
    setRunning(true);
    setError(null);
    setProgress(null);
    try {
      const result = await runDiscovery(activeSession, (p) => {
        if (isMountedRef.current) setProgress(p);
      });
      if (isMountedRef.current) setReport(result);
    } catch (e) {
      logWarn('settings', 'discovery failed', errorMeta(e));
      if (isMountedRef.current) setError(humanizeError(e)); // U4/U7: nada de mensajes técnicos en pantalla
    } finally {
      if (isMountedRef.current) setRunning(false);
    }
  };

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
              {`Revisados ${progress.scanned} de ${progress.total} · ${progress.found} encontrados`}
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
        <Collapsible toggleTestID="settings-advanced-toggle" testID="settings-advanced" icon="construct-outline" title="Opciones avanzadas" subtitle="Sistema de carga, lista de códigos">
            <Text style={styles.advancedNote}>No hace falta para usar la app.</Text>
            <VoltageProfileSection />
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
