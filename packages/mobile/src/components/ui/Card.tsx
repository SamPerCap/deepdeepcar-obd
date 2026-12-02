import React from 'react';
import { View, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { colors, spacing, radii } from '@/theme/tokens';

/** UI step 7 — common card: surface, border and generous padding (`xl` = 24). */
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
