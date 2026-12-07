import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { DiscoveryCard } from '@/components/DiscoveryCard';
import { DidSweepSection } from '@/components/DidSweepSection';
import { Collapsible } from '@/components/ui/SettingsGroup';
import { useDiscoveryStore } from '@/store/discovery_store';
import { useHealthReportStore } from '@/store/health_report_store';
import { loadUnitIdentifications } from '@/services/unit_identification_repository';
import { LOCAL_VEHICLE_ID } from '@/config/vehicle';
import { unitCards, type UnitCard } from '@/lib/unit_card_view';
import { unitFaults, type UnitFaultState } from '@/lib/car_units_view';
import { colors, radii, spacing, touch, typography, weights } from '@/theme/tokens';

const FAULT_COLOR: Record<UnitFaultState, string> = { unread: colors.muted, ok: colors.success, faults: colors.danger, note: colors.warn };

/** Loads the identification cards of the units found by the last discovery (reloads after a run). */
export function useUnitCards(): readonly UnitCard[] | null {
  const revision = useDiscoveryStore((s) => s.revision);
  const [cards, setCards] = useState<readonly UnitCard[] | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    void loadUnitIdentifications(LOCAL_VEHICLE_ID).then((list) => {
      if (mounted.current) setCards(unitCards(list));
    });
    return () => {
      mounted.current = false;
    };
  }, [revision]);
  return cards;
}

/**
 * SPEC 0075 RF4 — Coche → Centralitas: discovery on top, then one row per unit found (engine
 * first) with its fault word from the last read; a row opens the unit detail. SPEC 0077: the DID
 * sweep lives only here, in «Avanzado» (collapsed unless `advancedOpen`). The sweep does not depend
 * on this screen being mounted (SPEC 0071), so folding or leaving it does not stop a run.
 */
export function CarUnits({ onOpenUnit, advancedOpen = false }: { onOpenUnit: (address: string) => void; advancedOpen?: boolean }): React.JSX.Element {
  const cards = useUnitCards();
  const dtc = useHealthReportStore((s) => s.dtc);
  return (
    <View testID="car-units" style={styles.body}>
      <DiscoveryCard />
      <SectionHeader icon="hardware-chip-outline" title={cards && cards.length > 0 ? `Centralitas · ${cards.length}` : 'Centralitas'} subtitle="Toca una para ver su identificación, averías y sensores" />
      {cards && cards.length === 0 ? (
        <Text testID="car-units-empty" style={styles.muted}>
          Detecta los sensores para ver las centralitas de tu coche.
        </Text>
      ) : null}
      {cards?.map((card) => {
        const faults = unitFaults(card.address, dtc);
        return (
          <PressableScale
            key={card.key}
            testID={`car-unit-${card.key}`}
            accessibilityRole="button"
            accessibilityLabel={`${card.title}, dirección ${card.address}, averías: ${faults.word}`}
            onPress={() => onOpenUnit(card.address)}
            style={styles.row}
          >
            <Text style={styles.title} numberOfLines={1}>
              {card.title}
            </Text>
            <Text style={styles.address}>{card.address}</Text>
            <Text testID={`car-unit-${card.key}-faults`} style={[styles.faults, { color: FAULT_COLOR[faults.state] }]} numberOfLines={1}>
              {faults.word}
            </Text>
            <Text style={styles.chevron}>›</Text>
          </PressableScale>
        );
      })}
      <Collapsible
        key={advancedOpen ? 'advanced-open' : 'advanced'}
        testID="car-units-advanced"
        toggleTestID="car-units-advanced-toggle"
        initiallyOpen={advancedOpen}
        icon="construct-outline"
        title="Avanzado: exploración de centralitas"
        subtitle="Busca datos que no están en el catálogo. Tarda mucho; sigue en segundo plano."
      >
        <DidSweepSection />
      </Collapsible>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.sm, paddingHorizontal: spacing.lg },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: touch.minTarget,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.sm
  },
  title: { flex: 1, color: colors.fg, fontSize: typography.body, fontWeight: weights.cardTitle },
  address: { color: colors.muted, fontSize: typography.caption },
  faults: { maxWidth: '35%', fontSize: typography.caption },
  chevron: { color: colors.muted, fontSize: typography.sectionTitle },
  muted: { color: colors.muted, fontSize: typography.caption }
});
