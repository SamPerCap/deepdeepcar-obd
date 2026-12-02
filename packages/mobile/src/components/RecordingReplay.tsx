import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { LineChart } from '@/components/LineChart';
import { nextReplayPosition, valueAt, type TraceSeries } from '@/lib/trace_series';
import { formatDuration } from '@/lib/history_timeline';
import { formatValue } from '@/lib/chart_scale';
import { colors, spacing, radii, fonts, typography, touch } from '@/theme/tokens';

/** Paso del reloj del reproductor (ms reales) y avance por paso a velocidad 1x. */
export const REPLAY_TICK_MS = 250;
const SKIP_MS = 10_000;

export interface RecordingReplayProps {
  durationMs: number;
  series: readonly TraceSeries[];
}

/**
 * UI paso 3 — replay de una grabación: reproducir/pausa, saltos de 10 s, barra de posición
 * (pulsar para buscar) y una gráfica por serie que se dibuja hasta la posición actual.
 * El intervalo se limpia al pausar, al acabar y al desmontar (§12).
 */
export function RecordingReplay({ durationMs, series }: RecordingReplayProps): React.JSX.Element {
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [barWidth, setBarWidth] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!playing) return undefined;
    timer.current = setInterval(() => {
      setPosition((p) => {
        const next = nextReplayPosition(p, durationMs, REPLAY_TICK_MS);
        if (next.ended) setPlaying(false);
        return next.position;
      });
    }, REPLAY_TICK_MS);
    return () => {
      if (timer.current) clearInterval(timer.current);
      timer.current = null;
    };
  }, [playing, durationMs]);

  const togglePlay = () => {
    if (!playing && position >= durationMs) setPosition(0);
    setPlaying((p) => !p);
  };
  const seek = (t: number) => setPosition(Math.max(0, Math.min(durationMs, t)));
  const onBarPress = (e: GestureResponderEvent) => {
    if (barWidth > 0) seek((e.nativeEvent.locationX / barWidth) * durationMs);
  };
  const progress = durationMs > 0 ? position / durationMs : 0;

  return (
    <View testID="replay" style={styles.wrap}>
      <View style={styles.controls}>
        <PressableScale testID="replay-back" accessibilityRole="button" accessibilityLabel="Retroceder 10 segundos" onPress={() => seek(position - SKIP_MS)} style={styles.control}>
          <Text style={styles.controlLabel}>-10 s</Text>
        </PressableScale>
        <PressableScale testID="replay-toggle" accessibilityRole="button" accessibilityLabel={playing ? 'Pausar' : 'Reproducir'} onPress={togglePlay} style={[styles.control, styles.primary]}>
          <Text style={styles.controlLabel}>{playing ? 'Pausa' : 'Reproducir'}</Text>
        </PressableScale>
        <PressableScale testID="replay-forward" accessibilityRole="button" accessibilityLabel="Avanzar 10 segundos" onPress={() => seek(position + SKIP_MS)} style={styles.control}>
          <Text style={styles.controlLabel}>+10 s</Text>
        </PressableScale>
      </View>
      <PressableScale
        testID="replay-bar"
        accessibilityRole="adjustable"
        accessibilityLabel="Posición"
        accessibilityValue={{ min: 0, max: Math.round(durationMs / 1000), now: Math.round(position / 1000) }}
        onLayout={(e: LayoutChangeEvent) => setBarWidth(e.nativeEvent.layout.width)}
        onPress={onBarPress}
        style={styles.bar}
      >
        <View style={[styles.barFill, { width: `${Math.round(progress * 100)}%` }]} />
      </PressableScale>
      <Text testID="replay-position" style={styles.time}>
        {formatDuration(position)} / {formatDuration(durationMs)}
      </Text>
      {series.length === 0 ? (
        <Text style={styles.muted}>La grabación no tiene lecturas de parámetros que se puedan graficar (solo inicialización o averías).</Text>
      ) : null}
      {series.map((s) => {
        const values = s.points.map((p) => p.value);
        const min = Math.min(...values);
        const max = Math.max(...values);
        const now = valueAt(s.points, position);
        return (
          <View key={s.pid} testID={`replay-series-${s.pid}`} style={styles.card}>
            <View style={styles.cardHead}>
              <Text style={styles.label}>{s.label}</Text>
              <Text style={styles.value}>{now === null ? 'Sin dato aún' : `${formatValue(now, max - min)} ${s.unit}`}</Text>
            </View>
            <LineChart series={s.points} xDomain={[0, durationMs]} playhead={position} height={120} unit={s.unit} interactive />
            <Text style={styles.muted}>
              {formatValue(min, max - min)} a {formatValue(max, max - min)} {s.unit} · {s.points.length} lecturas
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.md },
  controls: { flexDirection: 'row', gap: spacing.sm },
  control: {
    flex: 1,
    minHeight: touch.minTarget,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: radii.md,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    backgroundColor: colors.surface
  },
  primary: { backgroundColor: colors.accentDim, borderColor: colors.accent },
  controlLabel: { color: colors.accent, fontSize: typography.body },
  bar: { height: touch.minTarget, justifyContent: 'center', backgroundColor: colors.surface, borderRadius: radii.sm, overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: colors.accentDim, borderRightColor: colors.accent, borderRightWidth: 2 },
  time: { color: colors.fg, fontFamily: fonts.mono, fontSize: typography.body, textAlign: 'center' },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.md, padding: spacing.md, gap: spacing.xs },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between' },
  label: { color: colors.fg, fontSize: typography.body },
  value: { color: colors.fg, fontFamily: fonts.mono, fontSize: typography.body },
  muted: { color: colors.muted, fontSize: typography.caption }
});
