import React from 'react';
import { Text, View, StyleSheet } from 'react-native';
import { useDeviceStore } from '@/store/device_store';
import { colors, spacing, radii, typography } from '@/theme/tokens';

/**
 * Shown while the adapter is linked but the ECU stopped answering (ignition
 * off, see `sensor_reader.ts:EcuSilentError`). Reading resumes by itself.
 */
export function EcuSilentBanner(): React.JSX.Element | null {
  const silent = useDeviceStore((s) => s.ecuSilent && s.connectionStatus === 'connected');
  if (!silent) return null;
  return (
    <View testID="ecu-silent-banner" accessibilityRole="alert" style={styles.banner}>
      <Text style={styles.title}>Contacto quitado</Text>
      <Text style={styles.body}>La centralita no responde. Las lecturas se reanudan solas al dar el contacto.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: colors.warnDim,
    borderColor: colors.warn,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.md,
    marginHorizontal: spacing.lg,
    marginTop: spacing.md
  },
  title: {
    color: colors.warn,
    fontSize: typography.body,
    fontWeight: '700'
  },
  body: {
    color: colors.fg,
    fontSize: typography.caption,
    marginTop: spacing.xs
  }
});
