import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { ReadingStatus } from '@/lib/sensor_status';
import { colors, spacing, radii } from '@/theme/tokens';

export interface AlertBannerProps {
  /** When false, the banner renders nothing (returns null). */
  visible: boolean;
  /** Message shown inside the banner. */
  message: string;
  /** Drives the banner color; 'Error' (red) is the default. */
  severity?: ReadingStatus;
}

/**
 * A simple presentational alert strip. Hidden entirely when `visible` is
 * false. Color reflects severity: red for Error, orange for Warning. Purely
 * driven by props — it holds no state and performs no data fetching.
 */
export function AlertBanner({ visible, message, severity = 'Error' }: AlertBannerProps): React.JSX.Element | null {
  if (!visible) {
    return null;
  }

  const backgroundColor = severity === 'Warning' ? colors.warn : colors.danger;

  return (
    <View style={[styles.banner, { backgroundColor }]} testID="alert-banner">
      <Text style={styles.text}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    padding: spacing.md,
    borderRadius: radii.sm,
    marginVertical: spacing.sm
  },
  text: {
    color: colors.bg,
    fontWeight: '600',
    textAlign: 'center'
  }
});
