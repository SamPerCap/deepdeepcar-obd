import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { cardStyle } from '@/components/ui/Card';
import { errorMeta } from '@/lib/error_meta';
import { humanizeError } from '@/lib/humanize_error';
import { logError } from '@/lib/logger';
import type { TripStatus } from '@/services/trip_logger';
import { consumptionText } from '@/lib/trip_consumption';
import {
  IDLE_STOP_OPTIONS_MIN,
  TripStartError,
  countStudyCandidates,
  hydrateTripStore,
  setTripIdleStopMin,
  startTrip,
  stopTrip,
  type TripMode
} from '@/services/trip_service';
import { exportTrip } from '@/services/trip_export';
import { useDeviceStore } from '@/store/device_store';
import { useDiscoveryStore } from '@/store/discovery_store';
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

const MODE_TEXT: Readonly<Record<TripMode, { label: string; help: string }>> = {
  normal: { label: 'Normal', help: 'Lee todos los sensores del coche durante el viaje y guarda un archivo para analizarlo.' },
  study: { label: 'Investigar códigos', help: 'Lee pocos códigos desconocidos muchas veces, para averiguar qué miden. No guarda el resto de sensores.' }
};

/** SPEC 0083 RF6, pure: «Grupo 2 · 24 códigos estudiados · quedan 141»; null in a normal trip. */
export function studyText(status: TripStatus | null): string | null {
  if (!status?.study) return null;
  const { group, studied, remaining } = status.study;
  return `Grupo ${group} · ${studied} ${studied === 1 ? 'código estudiado' : 'códigos estudiados'} · ${remaining === 1 ? 'queda' : 'quedan'} ${remaining}`;
}

export interface TripLogCardProps {
  /** SPEC 0088: on the driving lock, only start/stop and the status (always a normal trip). */
  readonly compact?: boolean;
  readonly onStart?: (mode: TripMode) => Promise<unknown>;
  readonly onStop?: () => Promise<unknown>;
  readonly onExport?: (tripId: number) => Promise<unknown>;
}

/**
 * SPEC 0069 — «Registro de viaje»: logs every sensor the car supports over a drive (Home).
 * Start needs a connection (and a discovery, checked by startTrip); stop always works.
 */
export function TripLogCard({ compact = false, onStart = startTrip, onStop = stopTrip, onExport = exportTrip }: TripLogCardProps): React.JSX.Element {
  const connected = useDeviceStore((s) => s.connectionStatus === 'connected');
  const status = useTripStore((s) => s.status);
  const lastTripId = useTripStore((s) => s.lastTripId);
  const idleStopMin = useTripStore((s) => s.idleStopMin);
  const discoveryRevision = useDiscoveryStore((s) => s.revision);
  const active = status?.active === true;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<TripMode>('normal');
  const [canStudy, setCanStudy] = useState(false);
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

  // SPEC 0083: the choice appears once the discovery has found unknown codes (it may finish after connecting).
  useEffect(() => {
    if (compact || !connected || active) return undefined;
    let current = true;
    void countStudyCandidates().then((n) => {
      if (current) setCanStudy(n > 0);
    });
    return () => {
      current = false;
    };
  }, [compact, connected, active, discoveryRevision]);

  // Not remembered: every trip starts as a normal one unless the user asks again.
  useEffect(() => {
    if (active) setMode('normal');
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

  const showModes = !compact && !active && connected && canStudy;
  const startMode: TripMode = showModes ? mode : 'normal';
  const shownMode: TripMode = active ? (status?.study ? 'study' : 'normal') : startMode;
  const study = studyText(status);
  const canStart = connected && !busy;
  const statusText = tripStatusText(status, now);
  const consumption = status?.tripId != null ? consumptionText(status, status.coverage) : null; // SPEC 0081, coverage SPEC 0082
  return (
    <View testID="trip-log-card" style={[cardStyle.card, styles.card]}>
      <Text style={styles.title}>Registro de viaje</Text>
      {showModes ? (
        <View style={styles.row} accessibilityRole="radiogroup">
          {(Object.keys(MODE_TEXT) as TripMode[]).map((m) => (
            <PressableScale
              key={m}
              testID={`trip-log-mode-${m}`}
              accessibilityRole="radio"
              accessibilityState={{ selected: mode === m, disabled: busy }}
              disabled={busy}
              onPress={() => setMode(m)}
              style={[styles.chip, mode === m && styles.chipOn]}
            >
              <Text style={[styles.chipLabel, mode === m && styles.chipLabelOn]}>{MODE_TEXT[m].label}</Text>
            </PressableScale>
          ))}
        </View>
      ) : null}
      {compact ? null : (
        <Text testID="trip-log-help" style={styles.muted}>
          {MODE_TEXT[shownMode].help}
        </Text>
      )}
      <PressableScale
        testID="trip-log-toggle"
        accessibilityRole="switch"
        accessibilityState={{ checked: active, disabled: active ? busy : !canStart }}
        accessibilityLabel="Registro de viaje"
        disabled={active ? busy : !canStart}
        onPress={() => (active ? run('stop', onStop) : run('start', () => onStart(startMode)))}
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
      {study ? (
        <Text testID="trip-log-study" style={styles.status}>
          {study}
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
      {!active && !compact ? (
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
      {!active && !compact && lastTripId !== null ? (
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
