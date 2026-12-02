import React, { useEffect, useRef } from 'react';
import { Animated, type ViewProps } from 'react-native';
import { motion, easeOut } from '@/theme/motion';
import { useReducedMotion } from '@/hooks/useReducedMotion';

export type FadeInProps = ViewProps & {
  /** Desde dónde entra: 'below' sube (resultados), 'above' baja (banner superior). */
  from?: 'below' | 'above';
};

/**
 * Entrada de bloques poco frecuentes (auditoría UI 2026-12, #5): opacidad 0->1
 * y 8 dp de desplazamiento en 220 ms con ease-out, en hilo nativo. Con «Quitar
 * animaciones» solo opacidad. No usar en lecturas en vivo ni listas largas.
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
