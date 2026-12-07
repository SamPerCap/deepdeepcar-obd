import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { colors, spacing, radii, fonts, typography, touch } from '@/theme/tokens';

export interface SegmentedControlProps<K extends string> {
  segments: ReadonlyArray<{ key: K; label: string }>;
  value: K;
  onChange: (key: K) => void;
  testID: string;
}

/**
 * SPEC 0072 — one row of equal-width segments at the top of a tab: the tab shows only the
 * selected one (never stacked). Each item is a `tab` of at least `touch.minTarget`; the
 * selection is not animated (UI step 9: tabs are not animated). Item testID: `<testID>-<key>`.
 */
export function SegmentedControl<K extends string>({ segments, value, onChange, testID }: SegmentedControlProps<K>): React.JSX.Element {
  return (
    <View testID={testID} accessibilityRole="tablist" style={styles.bar}>
      {segments.map((s) => {
        const selected = s.key === value;
        return (
          <PressableScale
            key={s.key}
            testID={`${testID}-${s.key}`}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={s.label}
            onPress={() => {
              if (!selected) onChange(s.key);
            }}
            style={[styles.item, selected && styles.itemSelected]}
          >
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.label, selected && styles.labelSelected]}>
              {s.label}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    padding: spacing.xs,
    gap: spacing.xs,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
  },
  item: {
    flex: 1,
    minHeight: touch.minTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm,
    paddingHorizontal: spacing.xs,
  },
  itemSelected: { backgroundColor: colors.accentDim },
  label: { color: colors.muted, fontFamily: fonts.body, fontSize: typography.body },
  labelSelected: { color: colors.accent, fontWeight: '700' },
});
