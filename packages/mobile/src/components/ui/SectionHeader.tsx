import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, fonts, typography, weights, iconSize } from '@/theme/tokens';
import type { IconName } from './icons';

export interface SectionHeaderProps {
  title: string;
  icon: IconName;
  /** A short line about what the section contains. */
  subtitle?: string;
  testID?: string;
  /** No top margin (first section of the screen). */
  first?: boolean;
}

/**
 * UI step 7 — section header: icon + title (22) + an optional line.
 * Carries generous space above (`spacing.section`) to separate blocks.
 */
export function SectionHeader({ title, icon, subtitle, testID, first = false }: SectionHeaderProps): React.JSX.Element {
  return (
    <View testID={testID} style={[styles.wrap, first && styles.first]}>
      <View style={styles.row}>
        <Ionicons name={icon} size={iconSize.section} color={colors.accent} />
        <Text accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
      </View>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: spacing.section, marginBottom: spacing.md, gap: spacing.xs },
  first: { marginTop: 0 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { color: colors.fg, fontFamily: fonts.body, fontSize: typography.sectionTitle, fontWeight: weights.sectionTitle, flexShrink: 1 },
  subtitle: { color: colors.muted, fontFamily: fonts.body, fontSize: typography.caption },
});
