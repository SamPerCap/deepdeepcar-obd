import React from 'react';
import { View, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { colors, spacing, radii } from '@/theme/tokens';

/** UI paso 7 — tarjeta común: superficie, borde y padding generoso (`xl` = 24). */
export function Card({ testID, style, children, accessibilityLabel }: {
  testID?: string;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
  accessibilityLabel?: string;
}): React.JSX.Element {
  return (
    <View testID={testID} accessibilityLabel={accessibilityLabel} style={[cardStyle.card, style]}>
      {children}
    </View>
  );
}

export const cardStyle = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.xl,
  },
});
