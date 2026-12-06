import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Collapsible } from '@/components/ui/SettingsGroup';
import type { UnitCard } from '@/lib/unit_card_view';
import { colors, radii, spacing, typography, weights } from '@/theme/tokens';

/**
 * SPEC 0061 RF5: «Centralitas» — one card per control unit found by discovery (engine and
 * the units behind the gateway), with what each one said about itself. Collapsed by default.
 */
export function UnitCardsSection({ cards }: { cards: readonly UnitCard[] }): React.JSX.Element | null {
  if (cards.length === 0) return null;
  return (
    <Collapsible
      testID="explorer-units"
      toggleTestID="explorer-units-toggle"
      title={`Centralitas · ${cards.length}`}
      icon="hardware-chip-outline"
      subtitle="Qué es cada una y qué versión lleva"
    >
      {cards.map((card) => (
        <View key={card.key} testID={`explorer-unit-${card.key}`} style={styles.card} accessibilityLabel={`${card.title}, dirección ${card.address}`}>
          <Text style={styles.title}>
            {card.title} <Text style={styles.address}>({card.address})</Text>
          </Text>
          {card.fields.map((f) => (
            <View key={f.label} style={styles.field}>
              <Text style={styles.label}>{f.label}</Text>
              <Text testID={`explorer-unit-${card.key}-${f.label}`} style={styles.value}>
                {f.value}
              </Text>
            </View>
          ))}
          {card.empty ? <Text style={styles.label}>{card.empty}</Text> : null}
        </View>
      ))}
    </Collapsible>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface2, borderRadius: radii.sm, padding: spacing.md, gap: spacing.sm, marginBottom: spacing.sm },
  title: { color: colors.fg, fontSize: typography.body, fontWeight: weights.cardTitle },
  address: { color: colors.muted, fontSize: typography.caption },
  field: { gap: 2 },
  label: { color: colors.muted, fontSize: typography.caption },
  value: { color: colors.fg, fontSize: typography.body }
});
