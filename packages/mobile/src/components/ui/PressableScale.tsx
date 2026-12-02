import React, { useRef } from 'react';
import { Animated, Pressable, type GestureResponderEvent, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { colors } from '@/theme/tokens';
import { motion } from '@/theme/motion';
import { useReducedMotion } from '@/hooks/useReducedMotion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** Extra touch margin around each pressable (dp), without enlarging what is visible. */
export const PRESS_HIT_SLOP = 8;

export type PressableScaleProps = Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle>;
  /** Android ripple (list rows, wide surfaces). Off by default. */
  ripple?: boolean;
};

/**
 * Common pressable of the app (UI audit 2026-12, #1/#3/#4): drops to 0.97 scale
 * and 0.75 opacity on touch (100 ms) and returns on release (150 ms), on the
 * native thread. With «Quitar animaciones» only the opacity changes. `button` role and
 * default `hitSlop`.
 */
export function PressableScale({ style, ripple = false, onPressIn, onPressOut, accessibilityRole = 'button', hitSlop = PRESS_HIT_SLOP, children, ...rest }: PressableScaleProps): React.JSX.Element {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(0)).current;

  const animateTo = (to: number, duration: number): void => {
    Animated.timing(progress, { toValue: to, duration, useNativeDriver: true }).start();
  };

  const handleIn = (e: GestureResponderEvent): void => {
    animateTo(1, motion.pressInMs);
    onPressIn?.(e);
  };
  const handleOut = (e: GestureResponderEvent): void => {
    animateTo(0, motion.pressOutMs);
    onPressOut?.(e);
  };

  const opacity = progress.interpolate({ inputRange: [0, 1], outputRange: [1, motion.pressOpacity] });
  const scale = progress.interpolate({ inputRange: [0, 1], outputRange: [1, motion.pressScale] });
  const feedback = reduced ? { opacity } : { opacity, transform: [{ scale }] };

  return (
    <AnimatedPressable
      {...rest}
      accessibilityRole={accessibilityRole}
      hitSlop={hitSlop}
      onPressIn={handleIn}
      onPressOut={handleOut}
      android_ripple={ripple ? { color: colors.accentDim } : undefined}
      style={[style, feedback]}
    >
      {children}
    </AnimatedPressable>
  );
}
