import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import type { ConnectionStatus } from '@/store/device_store';
import { colors, spacing, radii, fonts, typography } from '@/theme/tokens';

/** Connection pill labels per state (ported from topnav.js CONN_PILL_LABELS). */
export const CONN_PILL_LABELS: Record<ConnectionStatus, string> = {
  connected: 'Conectado · OBD-II',
  connecting: 'Sincronizando…',
  disconnected: 'Sin enlace',
};

/** Pill dot/icon color per state. */
export const CONN_PILL_COLORS: Record<ConnectionStatus, string> = {
  connected: colors.success,
  connecting: colors.warn,
  disconnected: colors.muted,
};

export interface AppHeaderProps {
  /** Real connection state (HomeScreen reads it from the store and passes it down). */
  connectionStatus: ConnectionStatus;
  /** Demo/simulator session: fixed «DEMO» badge (block C, U3). */
  demo?: boolean;
}

/** Connection pill (center/right): colored dot + per-state label. */
function ConnectionPill({ status }: { status: ConnectionStatus }): React.JSX.Element {
  return (
    <View
      testID="conn-pill"
      accessibilityRole="text"
      accessibilityLabel={`Estado de conexión: ${CONN_PILL_LABELS[status]}`}
      style={styles.pill}
    >
      <View testID="conn-pill-dot" style={[styles.pillDot, { backgroundColor: CONN_PILL_COLORS[status] }]} />
      <Text testID="conn-pill-label" style={styles.pillLabel}>
        {CONN_PILL_LABELS[status]}
      </Text>
    </View>
  );
}

/**
 * Home header (UI step 7): the same `ScreenHeader` as the other tabs
 * (icon + large «En vivo», SPEC 0074), with the brand as a small line above and, on the
 * right, the connection state (+ «DEMO»).
 */
export function AppHeader({ connectionStatus, demo = false }: AppHeaderProps): React.JSX.Element {
  return (
    <ScreenHeader
      testID="app-header"
      title="En vivo"
      icon="speedometer"
      eyebrow="DeepDeepCar"
      eyebrowTestID="app-header-brand"
      right={
        <>
          {demo ? (
            <View testID="demo-badge" accessibilityLabel="Modo demo: los datos no son de tu coche" style={styles.demoBadge}>
              <Text style={styles.demoBadgeLabel}>DEMO</Text>
            </View>
          ) : null}
          <ConnectionPill status={connectionStatus} />
        </>
      }
    />
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  pillDot: {
    width: 10,
    height: 10,
    borderRadius: radii.pill,
  },
  pillLabel: {
    color: colors.fg,
    fontFamily: fonts.body,
    fontSize: typography.caption,
  },
  demoBadge: {
    backgroundColor: colors.warnDim,
    borderColor: colors.warn,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  demoBadgeLabel: {
    color: colors.warn,
    fontFamily: fonts.mono,
    fontSize: typography.caption,
  },
});
