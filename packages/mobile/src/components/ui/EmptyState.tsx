import React from 'react';
import { Text, View, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, fonts, typography, weights, radii, touch, iconSize } from '@/theme/tokens';
import { PressableScale } from './PressableScale';
import type { IconName } from './icons';

export type EmptyStateProps = {
  testID?: string;
  icon: IconName;
  title: string;
  /** Uno o varios párrafos de explicación. */
  body?: string | readonly string[];
  action?: { testID?: string; label: string; onPress: () => void };
  /** Una sola línea discreta (listas que aún se están llenando). */
  compact?: boolean;
};

/**
 * Estado vacío común (auditoría UI 2026-12, #9): icono, título, explicación y,
 * si hay, una acción que saca al usuario del vacío. Mismo aspecto en Explorador,
 * Historial, Dispositivos y Registros.
 */
export function EmptyState({ testID, icon, title, body, action, compact = false }: EmptyStateProps): React.JSX.Element {
  if (compact) {
    return (
      <View testID={testID} style={styles.compact}>
        <Ionicons name={icon} size={iconSize.section} color={colors.muted} />
        <Text style={styles.compactText}>{title}</Text>
      </View>
    );
  }
  const paragraphs = body === undefined ? [] : typeof body === 'string' ? [body] : body;
  return (
    <View testID={testID} style={styles.wrap}>
      <Ionicons name={icon} size={iconSize.screen * 1.6} color={colors.muted} />
      <Text style={styles.title} accessibilityRole="header">{title}</Text>
      {paragraphs.map((p) => (
        <Text key={p} style={styles.body}>{p}</Text>
      ))}
      {action ? (
        <PressableScale testID={action.testID} onPress={action.onPress} style={styles.button}>
          <Text style={styles.buttonLabel}>{action.label}</Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: spacing.xl, gap: spacing.md },
  title: { color: colors.fg, fontFamily: fonts.body, fontSize: typography.title, fontWeight: weights.cardTitle, textAlign: 'center' },
  body: { color: colors.muted, fontFamily: fonts.body, fontSize: typography.body, textAlign: 'center' },
  button: {
    minHeight: touch.minTarget,
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    marginTop: spacing.sm,
    borderRadius: radii.sm,
    backgroundColor: colors.accentDim,
    borderWidth: 1,
    borderColor: colors.accentLine,
  },
  buttonLabel: { color: colors.accent, fontFamily: fonts.body, fontSize: typography.body, fontWeight: '700', textAlign: 'center' },
  compact: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.xl },
  compactText: { color: colors.muted, fontFamily: fonts.body, fontSize: typography.body },
});
