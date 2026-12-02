import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, fonts, typography, iconSize } from '@/theme/tokens';
import type { IconName } from '@/components/ui/icons';

/**
 * Pestañas por intención (evolución de UI, paso 2). Las claves son las rutas del stack que ya
 * existían, para no romper los enlaces internos: 'Health' es la pestaña Diagnóstico.
 */
export type MainNavTarget = 'Home' | 'TelemetryAdvanced' | 'Health' | 'History' | 'Settings';

/** UI paso 7: cada pestaña con icono relleno (activa) y de contorno (inactiva). */
/** Tope de escalado de fuente en las etiquetas de pestaña: 5 en una fila no caben a 130 % (auditoría UI #7). */
export const NAV_LABEL_MAX_SCALE = 1.15;

export const MAIN_NAV_ITEMS: ReadonlyArray<{ key: MainNavTarget; label: string; icon: IconName; iconActive: IconName }> = [
  { key: 'Home', label: 'Inicio', icon: 'home-outline', iconActive: 'home' },
  { key: 'TelemetryAdvanced', label: 'En vivo', icon: 'speedometer-outline', iconActive: 'speedometer' },
  { key: 'Health', label: 'Diagnóstico', icon: 'medkit-outline', iconActive: 'medkit' },
  { key: 'History', label: 'Historial', icon: 'time-outline', iconActive: 'time' },
  { key: 'Settings', label: 'Ajustes', icon: 'settings-outline', iconActive: 'settings' },
];

export function mainNavItem(key: MainNavTarget): (typeof MAIN_NAV_ITEMS)[number] {
  return MAIN_NAV_ITEMS.find((i) => i.key === key) ?? MAIN_NAV_ITEMS[0];
}

export function isMainNavTarget(name: string): name is MainNavTarget {
  return MAIN_NAV_ITEMS.some((i) => i.key === name);
}

/** Lo mínimo del navegador de stack que hace falta para cambiar de pestaña. */
export interface TabNavigation {
  popToTop: () => void;
  navigate: (name: MainNavTarget) => void;
  replace: (name: MainNavTarget) => void;
}

/**
 * Cambia de pestaña dejando el stack en [Inicio] o [Inicio, pestaña]: «atrás» vuelve a Inicio
 * en lugar de recorrer el historial de pestañas. Inicio nunca se desmonta (un `reset` la
 * remontaría y su `useConnection` relanzaría la reconexión, perdiendo la sesión del simulador).
 */
export function switchTab(navigation: TabNavigation, current: MainNavTarget, target: MainNavTarget): void {
  if (target === current) return;
  if (target === 'Home') navigation.popToTop();
  else if (current === 'Home') navigation.navigate(target);
  else navigation.replace(target);
}

export interface MainNavBarProps {
  current: MainNavTarget;
  onNavigate: (target: MainNavTarget) => void;
}

/** Barra inferior de las pestañas raíz: los cinco destinos principales a un toque. */
export function MainNavBar({ current, onNavigate }: MainNavBarProps): React.JSX.Element {
  return (
    <SafeAreaView edges={['bottom']} style={styles.safeArea}>
      <View testID="main-nav" accessibilityRole="tablist" style={styles.bar}>
        {MAIN_NAV_ITEMS.map((item) => {
          const active = item.key === current;
          return (
            <PressableScale
              key={item.key}
              testID={`main-nav-${item.key}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => {
                if (!active) onNavigate(item.key);
              }}
              style={styles.item}
            >
              <View style={[styles.marker, active && styles.markerActive]} />
              <Ionicons testID={`main-nav-${item.key}-icon`} name={active ? item.iconActive : item.icon} size={iconSize.tab} color={active ? colors.accent : colors.muted} />
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={NAV_LABEL_MAX_SCALE} style={[styles.label, active && styles.labelActive]}>{item.label}</Text>
            </PressableScale>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  bar: {
    flexDirection: 'row',
  },
  item: {
    flex: 1,
    alignItems: 'center',
    paddingTop: 0,
    paddingBottom: spacing.sm,
    paddingHorizontal: spacing.xs,
    minHeight: 64,
    justifyContent: 'flex-start',
    gap: 2,
  },
  marker: {
    width: 40,
    height: 4,
    marginBottom: spacing.xs,
    borderRadius: 2,
    backgroundColor: 'transparent',
  },
  markerActive: {
    backgroundColor: colors.accent,
  },
  label: {
    color: colors.muted,
    fontFamily: fonts.body,
    fontSize: typography.caption,
  },
  labelActive: {
    color: colors.accent,
    fontWeight: '700',
  },
});
