import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { cardStyle } from '@/components/ui/Card';
import { VehicleInfoCard } from '@/components/VehicleInfoCard';
import { useUnitCards } from '@/components/CarUnits';
import { useDeviceStore } from '@/store/device_store';
import { useHealthReportStore } from '@/store/health_report_store';
import { useAsyncAction } from '@/hooks/useAsyncAction';
import { quickRead } from '@/services/home_quick_read';
import { FAULT_STATE_ICON, FAULT_STATE_WORD, faultSummary, vehicleFromVin, type FaultState } from '@/lib/home_summary';
import type { CarSegment } from '@/navigation/types';
import { colors, radii, spacing, touch, typography, weights } from '@/theme/tokens';

const FAULT_STATE_COLOR: Record<FaultState, string> = { unread: colors.muted, ok: colors.success, attention: colors.warn, problem: colors.danger };

function LinkRow({ testID, label, onPress, children }: { testID: string; label: string; onPress: () => void; children: React.ReactNode }): React.JSX.Element {
  return (
    <PressableScale testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={[cardStyle.card, styles.link]}>
      {children}
      <Text style={styles.chevron}>›</Text>
    </PressableScale>
  );
}

/**
 * SPEC 0075 RF2 — Coche → Resumen: compact vehicle card, fault state of the last read, the quick
 * read and the 2-minute check, and the units line. No polling (live values stay on En vivo).
 * `canStart` = connected and not driving (or co-pilot); the screen shows the driving notice.
 */
export function CarSummary({ canStart, onSelect }: { canStart: boolean; onSelect: (segment: CarSegment) => void }): React.JSX.Element {
  const connectionStatus = useDeviceStore((s) => s.connectionStatus);
  const dtc = useHealthReportStore((s) => s.dtc);
  const milOn = useHealthReportStore((s) => s.milOn);
  const quickVin = useHealthReportStore((s) => s.vin);
  const usedCarVin = useHealthReportStore((s) => s.usedCar?.vin ?? null);
  const { busy, error, trigger } = useAsyncAction('CarSummary.quickRead', quickRead);
  const cards = useUnitCards();
  const vehicle = vehicleFromVin(quickVin ?? usedCarVin);
  const faults = faultSummary(dtc, milOn);
  const readDisabled = !canStart || busy;
  const unitsText =
    cards === null ? 'Centralitas' : cards.length === 0 ? 'Detecta los sensores para ver las centralitas' : `Centralitas: ${cards.length} ${cards.length === 1 ? 'encontrada' : 'encontradas'}`;

  return (
    <View testID="car-summary" style={styles.body}>
      <VehicleInfoCard compact vehicle={vehicle.title} platform={vehicle.subtitle} platformLabel="Identificación" showWireframe={vehicle.make === 'SEAT'} connectionStatus={connectionStatus} />
      <LinkRow testID="car-summary-faults" label={`Averías: ${FAULT_STATE_WORD[faults.state]}. ${faults.title}. Abrir Averías`} onPress={() => onSelect('faults')}>
        <View style={styles.grow}>
          <Text testID="car-summary-faults-state" style={[styles.stateWord, { color: FAULT_STATE_COLOR[faults.state] }]}>
            {`${FAULT_STATE_ICON[faults.state]} ${FAULT_STATE_WORD[faults.state]} · ${faults.title}`}
          </Text>
          <Text style={styles.muted} numberOfLines={2}>
            {faults.detail}
          </Text>
        </View>
      </LinkRow>
      <View style={styles.actions}>
        <PressableScale
          testID="car-summary-read"
          accessibilityRole="button"
          accessibilityState={{ disabled: readDisabled, busy }}
          disabled={readDisabled}
          onPress={trigger}
          style={[styles.action, styles.primary, readDisabled && styles.disabled]}
        >
          <Text style={[styles.primaryLabel, readDisabled && styles.disabledLabel]}>{busy ? 'Leyendo…' : 'Leer averías'}</Text>
        </PressableScale>
        <PressableScale testID="car-summary-check" accessibilityRole="button" onPress={() => onSelect('health')} style={[styles.action, styles.ghost]}>
          <Text style={styles.ghostLabel}>Chequeo de 2 min</Text>
        </PressableScale>
      </View>
      {error ? (
        <Text testID="car-summary-error" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <LinkRow testID="car-summary-units" label={`${unitsText}. Abrir Centralitas`} onPress={() => onSelect('units')}>
        <Text testID="car-summary-units-text" style={[styles.grow, styles.unitsText]}>
          {unitsText}
        </Text>
      </LinkRow>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.md, paddingHorizontal: spacing.lg },
  link: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: touch.minTarget },
  grow: { flex: 1 },
  stateWord: { fontSize: typography.body, fontWeight: '700' },
  muted: { color: colors.muted, fontSize: typography.caption },
  chevron: { color: colors.muted, fontSize: typography.sectionTitle },
  actions: { flexDirection: 'row', gap: spacing.md },
  action: { flex: 1, minHeight: touch.minTarget, borderRadius: radii.md, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center', padding: spacing.md },
  primary: { backgroundColor: colors.accentDim, borderColor: colors.accentLine },
  primaryLabel: { color: colors.accent, fontSize: typography.body, fontWeight: weights.cardTitle },
  ghost: { backgroundColor: colors.surface, borderColor: colors.border },
  ghostLabel: { color: colors.fg, fontSize: typography.body, fontWeight: weights.cardTitle },
  disabled: { backgroundColor: colors.surface2, borderColor: colors.borderStrong },
  disabledLabel: { color: colors.muted },
  error: { color: colors.danger, fontSize: typography.body },
  unitsText: { color: colors.fg, fontSize: typography.body }
});
