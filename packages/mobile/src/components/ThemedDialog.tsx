import React from 'react';
import { Modal, View, Text, StyleSheet } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { useDrivingRestricted } from '@/store/driving_store';
import { colors, spacing, radii, fonts, typography } from '@/theme/tokens';

export type ThemedDialogVariant = 'success' | 'error' | 'info';

export interface ThemedDialogProps {
  visible: boolean;
  variant?: ThemedDialogVariant;
  title: string;
  message: string;
  /** Close button text. Defaults to "Entendido". */
  confirmLabel?: string;
  onClose: () => void;
}

/** Dialog accent color according to the outcome. */
function accentFor(variant: ThemedDialogVariant): string {
  if (variant === 'success') return colors.success;
  if (variant === 'error') return colors.danger;
  return colors.accent;
}

/**
 * Custom modal pop-up, using the Revlink design system (color/type tokens),
 * instead of the native `Alert` — which uses the OS theme and not the app's. Semi-transparent
 * overlay + centered card with an accent stripe per variant
 * (success/error/info). State is held by the caller. SPEC 0088: a native Modal draws above the
 * driving lock, so the dialog hides while driving and comes back afterwards.
 */
export function ThemedDialog({
  visible,
  variant = 'info',
  title,
  message,
  confirmLabel = 'Entendido',
  onClose
}: ThemedDialogProps): React.JSX.Element | null {
  const accent = accentFor(variant);
  const locked = useDrivingRestricted();
  if (!visible || locked) {
    return null;
  }
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View testID="themed-dialog" style={styles.card}>
          <View style={[styles.accentBar, { backgroundColor: accent }]} />
          <Text testID="themed-dialog-title" style={[styles.title, { color: accent }]}>
            {title}
          </Text>
          <Text testID="themed-dialog-message" style={styles.message}>
            {message}
          </Text>
          <PressableScale
            testID="themed-dialog-confirm"
            accessibilityRole="button"
            onPress={onClose}
            style={[styles.button, { borderColor: accent }]}
          >
            <Text style={[styles.buttonLabel, { color: accent }]}>{confirmLabel}</Text>
          </PressableScale>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    padding: spacing.xl,
    gap: spacing.md,
    overflow: 'hidden'
  },
  accentBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 4
  },
  title: {
    fontFamily: fonts.display,
    fontSize: typography.cardTitle
  },
  message: {
    color: colors.muted,
    fontSize: typography.caption,
    lineHeight: 20
  },
  button: {
    marginTop: spacing.sm,
    alignSelf: 'flex-end',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg
  },
  buttonLabel: {
    fontFamily: fonts.mono,
    fontSize: typography.caption,
    fontWeight: '600'
  }
});
