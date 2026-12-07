import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { MAX_LARGE_PINS, type PinSize } from '@/lib/live_pins';
import { useLivePins } from '@/hooks/useLivePins';
import { colors, radii, spacing, touch, typography } from '@/theme/tokens';

type Choice = 'none' | PinSize;

export interface LivePinControlProps {
  sensorRef: string;
  /** Small tile: any canonical key (shown on En vivo only with a catalog formula). */
  canPinSmall: boolean;
  /** Large widget: catalog formula and a code the car supports. */
  canPinLarge: boolean;
}

/** Labels and disabled state of the three options (pure, tested). */
export function pinChoices(current: Choice, largeCount: number, canPinSmall: boolean, canPinLarge: boolean): ReadonlyArray<{ key: Choice; label: string; disabled: boolean }> {
  const largeFull = current !== 'large' && largeCount >= MAX_LARGE_PINS;
  return [
    { key: 'none', label: 'No', disabled: false },
    { key: 'small', label: 'Pequeño', disabled: !canPinSmall },
    { key: 'large', label: largeFull ? `Grande (máx. ${MAX_LARGE_PINS})` : 'Grande', disabled: !canPinLarge || largeFull }
  ];
}

/**
 * SPEC 0074 — «Fijar en En vivo» in the sensor detail: not pinned, small tile or large widget.
 * One control replaces the pre-0074 star and «Añadir a telemetría».
 */
export function LivePinControl({ sensorRef, canPinSmall, canPinLarge }: LivePinControlProps): React.JSX.Element {
  const { large, sizeOf, pin, unpin } = useLivePins();
  const current: Choice = sizeOf(sensorRef) ?? 'none';
  const choices = pinChoices(current, large.length, canPinSmall, canPinLarge);
  return (
    <View testID="detail-live-pin" style={styles.wrap}>
      <Text style={styles.title}>Fijar en En vivo</Text>
      <View accessibilityRole="radiogroup" style={styles.row}>
        {choices.map((c) => {
          const selected = c.key === current;
          return (
            <PressableScale
              key={c.key}
              testID={`detail-pin-${c.key}`}
              accessibilityRole="radio"
              accessibilityLabel={`Fijar en En vivo: ${c.label}`}
              accessibilityState={{ selected, disabled: c.disabled }}
              disabled={c.disabled}
              onPress={() => (c.key === 'none' ? unpin(sensorRef) : pin(sensorRef, c.key))}
              style={[styles.item, selected && styles.itemSelected, c.disabled && styles.itemDisabled]}
            >
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.label, selected && styles.labelSelected]}>
                {c.label}
              </Text>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  title: { color: colors.muted, fontSize: typography.caption },
  row: { flexDirection: 'row', gap: spacing.sm },
  item: {
    flex: 1,
    minHeight: touch.minTarget,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface
  },
  itemSelected: { borderColor: colors.accent, backgroundColor: colors.accentDim },
  itemDisabled: { backgroundColor: colors.surface2, borderColor: colors.borderStrong },
  label: { color: colors.fg, fontSize: typography.body },
  labelSelected: { color: colors.accent, fontWeight: '700' }
});
