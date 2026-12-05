import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { COPILOT_WARNING } from '@/lib/driving_mode';
import { useCopilotStore } from '@/store/copilot_store';
import { useDrivingMode } from '@/store/driving_store';
import { colors, fonts, radii, spacing, touch, typography } from '@/theme/tokens';

/**
 * SPEC 0060 — one-tap «Modo copiloto». Without `always` it only shows while the car is
 * moving (on or off), so the passenger can enable it and anyone can turn it off without stopping.
 */
export function CopilotToggle({ always = false, testID = 'copilot-toggle' }: { always?: boolean; testID?: string }): React.JSX.Element | null {
  const enabled = useCopilotStore((s) => s.enabled);
  const toggle = useCopilotStore((s) => s.toggle);
  const driving = useDrivingMode();
  if (!always && !driving) return null;
  return (
    <View style={styles.wrap}>
      <PressableScale
        testID={testID}
        accessibilityRole="switch"
        accessibilityState={{ checked: enabled }}
        accessibilityLabel="Modo copiloto"
        accessibilityHint={COPILOT_WARNING}
        onPress={toggle}
        style={[styles.button, enabled && styles.buttonOn]}
      >
        <Text style={[styles.label, enabled && styles.labelOn]}>{enabled ? 'Modo copiloto activo · Desactivar' : 'Activar modo copiloto'}</Text>
      </PressableScale>
      <Text testID={`${testID}-warning`} style={styles.warning}>
        {COPILOT_WARNING}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs, marginVertical: spacing.sm },
  button: {
    minHeight: touch.minTarget,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface2
  },
  buttonOn: { borderColor: colors.warn, backgroundColor: colors.warnDim },
  label: { color: colors.fg, fontFamily: fonts.body, fontSize: typography.body, fontWeight: '600' },
  labelOn: { color: colors.warn },
  warning: { color: colors.muted, fontFamily: fonts.body, fontSize: typography.caption }
});
