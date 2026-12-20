import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { cardStyle } from '@/components/ui/Card';
import { errorMeta } from '@/lib/error_meta';
import { humanizeError } from '@/lib/humanize_error';
import { logError } from '@/lib/logger';
import type { TripStatus } from '@/services/trip_logger';
import { consumptionText } from '@/lib/trip_consumption';
import { IDLE_STOP_OPTIONS_MIN, TripStartError, hydrateTripStore, setTripIdleStopMin, startTrip, stopTrip } from '@/services/trip_service';
import { exportTrip } from '@/services/trip_export';
import { useDeviceStore } from '@/store/device_store';
import { useTripStore } from '@/store/trip_store';
import { colors, fonts, radii, spacing, touch, typography } from '@/theme/tokens';

/** SPEC 0069 RF1: one big control, usable while driving (no text field). */
const BIG_TARGET = 72;

const END_REASON_TEXT: Readonly<Record<string, string>> = {
  user: 'detenido',
  idle: 'parado solo: sin datos',
  error: 'parado por un error',
  interrupted: 'interrumpido'
};

const mmss = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const grouped = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** Pure: the status line under the button («Grabando 12:34 · 8,7 lect/s · 3.420 muestras · 1 reconexión»). */
export function tripStatusText(status: TripStatus | null, now: number): string | null {
  if (!status || status.tripId === null) return null;
  const parts = [
    status.active ? `Grabando ${mmss(now - (status.startedAt ?? now))}` : `Último viaje ${END_REASON_TEXT[status.endReason ?? ''] ?? 'detenido'}`,
    `${status.activeSignals}/${status.signals} señales`
  ];
  const perSecond = status.sps ?? status.rps; // SPEC 0070: signals/s when the logger measures it
  if (perSecond !== null && perSecond !== undefined) parts.push(`${perSecond.toFixed(1).replace('.', ',')} lect/s`);
  parts.push(`${grouped(status.samples)} muestras`);
  if (status.reconnects > 0) parts.push(`${status.reconnects} ${status.reconnects === 1 ? 'reconexión' : 'reconexiones'}`);
  return parts.join(' · ');
}

export interface TripLogCardProps {
  readonly onStart?: () => Promise<unknown>;
  readonly onStop?: () => Promise<unknown>;
  readonly onExport?: (tripId: number) => Promise<unknown>;
}

/**
 * SPEC 0069 — «Registro de viaje»: logs every sensor the car supports over a drive (Home).
 * Start needs a connection (and a discovery, checked by startTrip); stop always works.
 */
export function TripLogCard({ onStart = startTrip, onStop = stopTrip, onExport = exportTrip }: TripLogCardProps): React.JSX.Element {
  const connected = useDeviceStore((s) => s.connectionStatus === 'connected');
  const status = useTripStore((s) => s.status);
  const lastTripId = useTripStore((s) => s.lastTripId);
  const idleStopMin = useTripStore((s) => s.idleStopMin);
  const active = status?.active === true;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    void hydrateTripStore().catch(() => undefined);
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);

  const run = (tag: string, fn: () => Promise<unknown>): void => {
    setError(null);
    setBusy(true);
    fn()
      .catch((e: unknown) => {
        logError(`TripLogCard.${tag}`, 'trip action failed', errorMeta(e));
        if (mounted.current) setError(e instanceof TripStartError ? e.message : humanizeError(e));
      })
      .finally(() => mounted.current && setBusy(false));
  };

  const canStart = connected && !busy;
  const statusText = tripStatusText(status, now);
  const consumption = status?.tripId != null ? consumptionText(status, status.coverage) : null; // SPEC 0081, coverage SPEC 0082
  return (
    <View testID="trip-log-card" style={[cardStyle.card, styles.card]}>
      <Text style={styles.title}>Registro de viaje</Text>
      <Text style={styles.muted}>Lee todos los sensores del coche durante el viaje y guarda un archivo para analizarlo.</Text>
      <PressableScale
        testID="trip-log-toggle"
        accessibilityRole="switch"
        accessibilityState={{ checked: active, disabled: active ? busy : !canStart }}
        accessibilityLabel="Registro de viaje"
        disabled={active ? busy : !canStart}
        onPress={() => (active ? run('stop', onStop) : run('start', onStart))}
        style={[styles.button, active && styles.buttonOn, !active && !canStart && styles.buttonDisabled]}
      >
        <Text style={[styles.buttonLabel, active && styles.buttonLabelOn]}>{active ? 'Detener registro' : 'Iniciar registro de viaje'}</Text>
      </PressableScale>
      {!active && !connected ? (
        <Text testID="trip-log-needs-connection" style={styles.muted}>
          Conecta el adaptador para empezar.
        </Text>
      ) : null}
      {statusText ? (
        <Text testID="trip-log-status" style={styles.status}>
          {statusText}
        </Text>
      ) : null}
      {consumption ? (
        <Text testID="trip-log-consumption" style={styles.consumption}>
          {consumption}
        </Text>
      ) : null}
      {error ? (
        <Text testID="trip-log-error" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {!active ? (
        <View style={styles.row}>
          <Text style={styles.muted}>Parar solo tras</Text>
          {IDLE_STOP_OPTIONS_MIN.map((min) => (
            <PressableScale
              key={min}
              testID={`trip-log-idle-${min}`}
              accessibilityRole="radio"
              accessibilityState={{ selected: idleStopMin === min }}
              onPress={() => void setTripIdleStopMin(min).catch(() => undefined)}
              style={[styles.chip, idleStopMin === min && styles.chipOn]}
            >
              <Text style={[styles.chipLabel, idleStopMin === min && styles.chipLabelOn]}>{`${min} min`}</Text>
            </PressableScale>
          ))}
          <Text style={styles.muted}>sin datos</Text>
        </View>
      ) : null}
      {!active && lastTripId !== null ? (
        <PressableScale testID="trip-log-export" accessibilityRole="button" disabled={busy} onPress={() => run('export', () => onExport(lastTripId))} style={styles.secondary}>
          <Text style={styles.secondaryLabel}>Exportar viaje</Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm, padding: spacing.lg, marginBottom: spacing.lg },
  title: { color: colors.fg, fontFamily: fonts.body, fontSize: typography.cardTitle, fontWeight: '700' },
  muted: { color: colors.muted, fontFamily: fonts.body, fontSize: typography.caption },
  status: { color: colors.fg, fontFamily: fonts.mono, fontSize: typography.caption },
  consumption: { color: colors.fg, fontFamily: fonts.mono, fontSize: typography.body },
  error: { color: colors.danger, fontFamily: fonts.body, fontSize: typography.caption },
  button: {
    minHeight: BIG_TARGET,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.accentLine,
    backgroundColor: colors.accentDim
  },
  buttonOn: { borderColor: colors.danger, backgroundColor: colors.dangerDim },
  buttonDisabled: { opacity: 0.5 },
  buttonLabel: { color: colors.accent, fontFamily: fonts.body, fontSize: typography.bodyLarge, fontWeight: '700' },
  buttonLabelOn: { color: colors.danger },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  chip: {
    minHeight: touch.minTarget,
    minWidth: 64,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border
  },
  chipOn: { borderColor: colors.accent, backgroundColor: colors.accentDim },
  chipLabel: { color: colors.muted, fontFamily: fonts.body, fontSize: typography.caption },
  chipLabelOn: { color: colors.accent },
  secondary: {
    minHeight: touch.minTarget,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface2
  },
  secondaryLabel: { color: colors.fg, fontFamily: fonts.body, fontSize: typography.body, fontWeight: '600' }
});
