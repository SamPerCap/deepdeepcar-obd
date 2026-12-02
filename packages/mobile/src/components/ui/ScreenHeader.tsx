import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, fonts, typography, weights, iconSize } from '@/theme/tokens';
import type { IconName } from './icons';

export interface ScreenHeaderProps {
  title: string;
  icon: IconName;
  /** Línea pequeña sobre el título (p. ej. la marca en Inicio). */
  eyebrow?: string;
  eyebrowTestID?: string;
  /** Contenido a la derecha (estado de conexión, DEMO). */
  right?: React.ReactNode;
  testID?: string;
}

/**
 * UI paso 7 — identidad de pestaña: icono de acento + título grande arriba de
 * cada pestaña, idéntico en las cinco, para saber dónde estás sin leer.
 */
export function ScreenHeader({ title, icon, eyebrow, eyebrowTestID, right, testID = 'screen-header' }: ScreenHeaderProps): React.JSX.Element {
  return (
    <SafeAreaView edges={['top']} style={styles.safeArea}>
      <View testID={testID} style={styles.header}>
        <View style={styles.left}>
          <Ionicons name={icon} size={iconSize.screen} color={colors.accent} />
          <View style={styles.titles}>
            {eyebrow ? (
              <Text testID={eyebrowTestID} style={styles.eyebrow}>
                {eyebrow}
              </Text>
            ) : null}
            <Text testID={`${testID}-title`} accessibilityRole="header" numberOfLines={1} style={styles.title}>
              {title}
            </Text>
          </View>
        </View>
        {right ? <View style={styles.right}>{right}</View> : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { backgroundColor: colors.surface, zIndex: 10 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  left: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexShrink: 1 },
  titles: { flexShrink: 1 },
  eyebrow: { color: colors.accent, fontFamily: fonts.mono, fontSize: typography.caption, letterSpacing: 1 },
  title: { color: colors.fg, fontFamily: fonts.body, fontSize: typography.screenTitle, fontWeight: weights.screenTitle },
  right: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 0 },
});
