import type { ComponentProps } from 'react';
import type { Ionicons } from '@expo/vector-icons';

/** Nombre de icono de Ionicons (incluido en Expo: sin dependencia nativa nueva). */
export type IconName = ComponentProps<typeof Ionicons>['name'];
