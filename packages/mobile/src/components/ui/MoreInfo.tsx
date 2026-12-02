import React, { useState } from 'react';
import { Text, View, StyleSheet } from 'react-native';
import { PressableScale } from './PressableScale';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, fonts, typography, touch } from '@/theme/tokens';

/**
 * UI paso 7 — «Más info»: las explicaciones largas quedan plegadas; a la vista
 * solo una línea corta. El contenido se monta al desplegar.
 */
export function MoreInfo({ testID, children }: { testID?: string; children: React.ReactNode }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <View>
      <PressableScale
        testID={testID ? `${testID}-toggle` : undefined}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}
        style={styles.toggle}
      >
        <Ionicons name={open ? 'chevron-up' : 'information-circle-outline'} size={20} color={colors.accent} />
        <Text style={styles.toggleLabel}>{open ? 'Menos info' : 'Más info'}</Text>
      </PressableScale>
      {open ? (
        <View testID={testID} style={styles.body}>
          {typeof children === 'string' ? <Text style={styles.text}>{children}</Text> : children}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  toggle: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, minHeight: touch.minTarget, alignSelf: 'flex-start' },
  toggleLabel: { color: colors.accent, fontFamily: fonts.body, fontSize: typography.body },
  body: { paddingBottom: spacing.sm },
  text: { color: colors.muted, fontFamily: fonts.body, fontSize: typography.caption },
});
