import React from 'react';
import { StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/ui/PressableScale';
import { colors, iconSize, radii, touch } from '@/theme/tokens';

export interface PinToggleProps {
  testID: string;
  pinned: boolean;
  onToggle: () => void;
  /** Sensor name for TalkBack («Fijar en En vivo: Régimen del motor»). */
  name?: string;
}

/** SPEC 0074: «Fijar en En vivo» toggle on rows and tiles (the old star). Filled/outline + label, not colour alone. */
export function PinToggle({ testID, pinned, onToggle, name }: PinToggleProps): React.JSX.Element {
  const word = pinned ? 'Quitar de En vivo' : 'Fijar en En vivo';
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected: pinned }}
      accessibilityLabel={name ? `${word}: ${name}` : word}
      onPress={onToggle}
      style={styles.pin}
    >
      <Ionicons name={pinned ? 'pin' : 'pin-outline'} size={iconSize.section} color={pinned ? colors.accent : colors.muted} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  pin: { minWidth: touch.minTarget, minHeight: touch.minTarget, alignItems: 'center', justifyContent: 'center', borderRadius: radii.sm }
});
