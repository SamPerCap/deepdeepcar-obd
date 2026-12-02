import type { ComponentProps } from 'react';
import type { Ionicons } from '@expo/vector-icons';

/** Ionicons icon name (bundled with Expo: no new native dependency). */
export type IconName = ComponentProps<typeof Ionicons>['name'];
