import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, fonts, typography, weights, iconSize } from '@/theme/tokens';
import type { IconName } from './icons';

export interface SectionHeaderProps {
  title: string;
  icon: IconName;
  /** Una línea corta de qué contiene la sección. */
  subtitle?: string;
  testID?: string;
  /** Sin margen superior (primera sección de la pantalla). */
  first?: boolean;
}

/**
 * UI paso 7 — cabecera de sección: icono + título (22) + una línea opcional.
 * Lleva el aire grande arriba (`spacing.section`) para separar bloques.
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
