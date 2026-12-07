import React, { useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { EmptyState } from '@/components/ui/EmptyState';
import { useDiscoveryStore } from '@/store/discovery_store';
import { loadDiscoveryReport } from '@/services/discovery_repository';
import { copyToClipboard } from '@/services/clipboard';
import { LOCAL_VEHICLE_ID } from '@/config/vehicle';
import { ENGINE_ECU_ADDRESS } from '@/core/constants/ecu_names';
import { codeLabel, sensorNameForCode, STATUS_LABELS } from '@/lib/discovered_code_view';
import type { DiscoveredCode, CodeStatus } from '@/core/value_objects/discovered_code';
import type { DiscoveryReport } from '@/core/value_objects/discovery_report';
import { colors, fonts, radii, spacing, touch, typography } from '@/theme/tokens';

/** Status chip color per CodeStatus (Revlink tokens, no raw hex). */
function statusChipColor(status: CodeStatus): string {
  if (status === 'SUPPORTED') return colors.success;
  if (status === 'LOCKED') return colors.warn;
  if (status === 'NEGATIVE') return colors.danger;
  return colors.muted;
}

/** One result row: label + sensor name (if any) + status chip (testIDs kept from Ajustes, SPEC 0028). */
const ResultRow = React.memo(function ResultRow({ code }: { code: DiscoveredCode }): React.JSX.Element {
  const base = `settings-result-${code.kind}-${code.id}`;
  const name = sensorNameForCode(code);
  return (
    <View testID={base} style={styles.row}>
      <Text testID={`${base}-label`} style={styles.label}>
        {codeLabel(code)}
      </Text>
      {name ? (
        <Text testID={`${base}-name`} style={styles.name}>
          {name}
        </Text>
      ) : null}
      <Text testID={`${base}-status`} style={[styles.chip, { color: statusChipColor(code.status) }]}>
        {STATUS_LABELS[code.status]}
      </Text>
    </View>
  );
});

/**
 * SPEC 0077 RF3 — developer view of the engine discovery report (moved from Ajustes →
 * Opciones avanzadas): virtualized list (R5) and «Copiar lista de códigos (JSON)».
 */
export function EngineCodesScreen(): React.JSX.Element {
  const revision = useDiscoveryStore((s) => s.revision);
  const [report, setReport] = useState<DiscoveryReport | null | undefined>(undefined);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    void loadDiscoveryReport(LOCAL_VEHICLE_ID, ENGINE_ECU_ADDRESS).then((r) => {
      if (mounted.current) setReport(r);
    });
    return () => {
      mounted.current = false;
    };
  }, [revision]);

  if (report === null) {
    return (
      <View testID="engine-codes" style={styles.screen}>
        <EmptyState testID="engine-codes-empty" icon="list-outline" title="Sin lista de códigos" body="Detecta los sensores en Coche → Centralitas." />
      </View>
    );
  }
  return (
    <FlatList
      testID="engine-codes"
      style={styles.screen}
      contentContainerStyle={styles.content}
      data={report?.codes ?? []}
      keyExtractor={(c) => c.identityKey()}
      renderItem={({ item }) => <ResultRow code={item} />}
      initialNumToRender={20}
      windowSize={5}
      ListHeaderComponent={
        report ? (
          <View style={styles.header}>
            <Text style={styles.note}>Códigos revisados en la centralita de motor (7E0)</Text>
            <PressableScale testID="settings-copy-button" accessibilityRole="button" onPress={() => void copyToClipboard(JSON.stringify(report.toJSON()))} style={styles.copy}>
              <Text style={styles.copyLabel}>Copiar lista de códigos (JSON)</Text>
            </PressableScale>
          </View>
        ) : null
      }
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.sm, paddingBottom: spacing.xxxl },
  header: { gap: spacing.sm, marginBottom: spacing.sm },
  note: { color: colors.muted, fontSize: typography.caption },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm
  },
  label: { color: colors.fg, fontFamily: fonts.mono, fontSize: typography.caption },
  name: { flex: 1, color: colors.muted, fontSize: typography.caption },
  chip: { fontFamily: fonts.mono, fontSize: typography.caption },
  copy: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    minHeight: touch.minTarget,
    justifyContent: 'center',
    alignItems: 'center'
  },
  copyLabel: { color: colors.fg, fontSize: typography.body }
});
