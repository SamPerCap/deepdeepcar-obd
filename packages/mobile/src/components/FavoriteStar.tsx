import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/ui/PressableScale';
import { colors, iconSize, radii, spacing, touch, typography } from '@/theme/tokens';

export interface FavoriteStarProps {
  testID: string;
  favorite: boolean;
  onToggle: () => void;
  /** Sensor name for TalkBack («Marcar favorito: Régimen del motor»). */
  name?: string;
  /** Show the word next to the star (wide rows); icon-only rows still carry it in the a11y label. */
  showLabel?: boolean;
}

/** SPEC 0058: star toggle used wherever a sensor appears. Filled/outline + word, not colour alone. */
export function FavoriteStar({ testID, favorite, onToggle, name, showLabel = false }: FavoriteStarProps): React.JSX.Element {
  const word = favorite ? 'Quitar de favoritos' : 'Marcar favorito';
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected: favorite }}
      accessibilityLabel={name ? `${word}: ${name}` : word}
      onPress={onToggle}
      style={[styles.star, showLabel && styles.withLabel]}
    >
      <Ionicons name={favorite ? 'star' : 'star-outline'} size={iconSize.section} color={favorite ? colors.accent : colors.muted} />
      {showLabel ? <Text style={styles.label}>{favorite ? 'Favorito' : 'Marcar favorito'}</Text> : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  star: { minWidth: touch.minTarget, minHeight: touch.minTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radii.sm },
  withLabel: { flexDirection: 'row', gap: spacing.xs, paddingHorizontal: spacing.md, borderWidth: 1, borderColor: colors.borderStrong },
  label: { color: colors.fg, fontSize: typography.body, fontWeight: '600' }
});
