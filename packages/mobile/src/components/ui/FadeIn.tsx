import React, { useEffect, useRef } from 'react';
import { Animated, type ViewProps } from 'react-native';
import { motion, easeOut } from '@/theme/motion';
import { useReducedMotion } from '@/hooks/useReducedMotion';

export type FadeInProps = ViewProps & {
  /** Where it enters from: 'below' rises (results), 'above' drops (top banner). */
  from?: 'below' | 'above';
};

/**
 * Entrance for infrequent blocks (UI audit 2026-12, #5): opacity 0->1
 * and 8 dp of displacement in 220 ms with ease-out, on the native thread. With «Quitar
 * animaciones» opacity only. Do not use on live readings or long lists.
 */
export function FadeIn({ from = 'below', style, children, ...rest }: FadeInProps): React.JSX.Element {
  const reduced = useReducedMotion();
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = Animated.timing(progress, { toValue: 1, duration: motion.enterMs, easing: easeOut, useNativeDriver: true });
    anim.start();
    return () => anim.stop();
  }, [progress]);

  const offset = from === 'below' ? motion.enterOffset : -motion.enterOffset;
  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [offset, 0] });
  const anim = reduced ? { opacity: progress } : { opacity: progress, transform: [{ translateY }] };

  return (
    <Animated.View {...rest} style={[style, anim]}>
      {children}
    </Animated.View>
  );
}
