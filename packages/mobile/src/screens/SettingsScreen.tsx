import React, { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { RecordingSettingsSection } from '@/components/RecordingSettingsSection';
import { VoltageProfileSection } from '@/components/VoltageProfileSection';
import { DidSweepSection } from '@/components/DidSweepSection';

import { LOCAL_VEHICLE_ID } from '@/config/vehicle';
import { loadDiscoveryReport } from '@/services/discovery_repository';
import { useDiscoveryStore } from '@/store/discovery_store';
import { copyToClipboard } from '@/services/clipboard';
import { codeLabel, sensorNameForCode, STATUS_LABELS } from '@/lib/discovered_code_view';
import { DiscoveredCode, type CodeStatus } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import type { SettingsScreenProps } from '@/navigation/types';
import { colors, spacing, radii, fonts, typography, touch } from '@/theme/tokens';
import { CopilotToggle } from '@/components/CopilotToggle';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Card } from '@/components/ui/Card';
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
  const [report, setReport] = useState<DiscoveryReport | null>(null);
  // SPEC 0075: discovery runs from Coche → Centralitas; reload the engine report after each run.
  const revision = useDiscoveryStore((s) => s.revision);
  const isMountedRef = useRef(true);

  useEffect(
    () => () => {
      isMountedRef.current = false;
    },
    []
  );

  useEffect(() => {
    void loadDiscoveryReport(LOCAL_VEHICLE_ID, DEFAULT_ECU).then((r) => {
      if (r && isMountedRef.current) setReport(r);
    });
  }, [revision]);

  const handleCopy = (): void => {
    if (report) void copyToClipboard(JSON.stringify(report.toJSON()));
  };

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
        <SectionHeader icon="radio-button-on-outline" title="Grabación y demo" subtitle="Grabar sesiones y probar sin adaptador" />
        <RecordingSettingsSection />
        <SectionHeader icon="options-outline" title="Más opciones" subtitle="Detalle técnico, plegado" />
        <Collapsible toggleTestID="settings-advanced-toggle" testID="settings-advanced" icon="construct-outline" title="Opciones avanzadas" subtitle="Sistema de carga, exploración, lista de códigos">
            <Text style={styles.advancedNote}>No hace falta para usar la app.</Text>
            <VoltageProfileSection />
            <DidSweepSection />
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
