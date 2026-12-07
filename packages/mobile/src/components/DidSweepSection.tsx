import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { InvalidSweepRangeError, moveUnitFirst, parseCustomRange, type CustomRange } from '@/application/services/did_sweep_plan';
import {
  pauseBackgroundSweep,
  refreshSweepOverview,
  resumeBackgroundSweep,
  setBackgroundSweepEnabled
} from '@/services/did_sweep_background';
import { resetSweepUnit } from '@/services/did_sweep_repository';
import { setSweepOrder } from '@/services/did_sweep_settings';
import { LOCAL_VEHICLE_ID } from '@/config/vehicle';
import { useDidSweepStore, type SweepPauseReason } from '@/store/did_sweep_store';
import { useDeviceStore } from '@/store/device_store';
import { useDiscoveryStore } from '@/store/discovery_store';
import { useDrivingRestricted } from '@/store/driving_store';
import { rangeSummary, sweepUnitRows, SWEEP_STATE_LABELS, hitCountsByUnit, type SweepUnitRow } from '@/lib/did_sweep_progress';
import { sweepUnitLabel } from '@/lib/did_sweep_format';
import { errorMeta } from '@/lib/error_meta';
import { logWarn } from '@/lib/logger';
import { colors, radii, spacing, touch, typography } from '@/theme/tokens';

/** Hits listed when a unit is expanded; the rest are counted. */
export const MAX_LISTED_HITS = 12;
/** Bytes of a hit shown (hex), the rest replaced by «…». */
const HIT_HEX_CHARS = 16;

const PAUSE_TEXT: Readonly<Record<Exclude<SweepPauseReason, null>, string>> = {
  user: 'En pausa hasta que pulses «Reanudar» o vuelvas a conectar.',
  discovery: 'En pausa mientras se detectan los sensores.',
  silent: 'En pausa: las centralitas no responden (¿contacto quitado?). Seguirá sola cuando respondan.',
  link: 'Seguirá sola al conectar el adaptador.',
  disabled: 'Desactivada: no explora en segundo plano.'
};

/**
 * SPEC 0065 RF6 / SPEC 0071 RF6 — «Exploración de centralitas» (Settings → Opciones avanzadas): the
 * background setting, one compact row per unit (%, hits, state) that expands to its hits and per-range
 * summary, and the manual controls (pause/resume, explore now, reset a unit, unit first, custom range).
 * The sweep itself runs in the background (`services/did_sweep_background.ts`), not in this screen.
 */
export function DidSweepSection(): React.JSX.Element {
  const discoveryRunning = useDiscoveryStore((s) => s.running); // SPEC 0075: discovery runs from Coche
  const connected = useDeviceStore((s) => s.activeSession !== null);
  const driving = useDrivingRestricted();
  const running = useDidSweepStore((s) => s.running);
  const runningEcu = useDidSweepStore((s) => s.runningEcu);
  const live = useDidSweepStore((s) => s.units);
  const overview = useDidSweepStore((s) => s.overview);
  const pauseReason = useDidSweepStore((s) => s.pauseReason);
  const message = useDidSweepStore((s) => s.message);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [form, setForm] = useState({ ecu: '', start: '', end: '' });
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    void refreshSweepOverview();
  }, []);

  const rows = useMemo(
    () =>
      overview
        ? sweepUnitRows({ present: overview.present, progress: overview.progress, hitCounts: hitCountsByUnit(overview.hits), order: overview.order, runningEcu: running ? runningEcu : null })
        : [],
    [overview, running, runningEcu]
  );
  const enabled = overview?.enabled ?? true;
  const canStart = connected && !running && !discoveryRunning;
  const current = running && runningEcu ? live[runningEcu] : undefined;

  const guard = (what: string, fn: () => Promise<unknown>): void => {
    fn()
      .then(() => refreshSweepOverview())
      .catch((error: unknown) => logWarn('did_sweep', what, errorMeta(error)));
  };

  const addRange = (): void => {
    try {
      const range: CustomRange = parseCustomRange(form.ecu || rows[0]?.ecu || '', form.start, form.end);
      if (!(overview?.present ?? []).includes(range.ecu)) throw new InvalidSweepRangeError('Esa centralita no está entre las detectadas.');
      setForm({ ecu: '', start: '', end: '' });
      setFormError(null);
      void resumeBackgroundSweep([range]);
    } catch (error) {
      setFormError(error instanceof InvalidSweepRangeError ? error.message : 'Rango no válido.');
    }
  };

  const status = running
    ? `Explorando ${runningEcu ? sweepUnitLabel(runningEcu) : ''}${current?.currentDid ? ` · 0x${current.currentDid}` : ''}`
    : pauseReason
      ? PAUSE_TEXT[pauseReason]
      : message;

  return (
    <View testID="did-sweep" style={styles.section}>
      <Text style={styles.title}>Exploración de centralitas</Text>
      <Text style={styles.note}>
        Pregunta a cada centralita qué datos tiene, solo leyendo, poco a poco en cada viaje y sin frenar el registro. Lo que responde aparece en «Sensores» y
        en el paquete de diagnóstico.
      </Text>
      <View style={styles.toggleRow}>
        <Text style={[styles.label, styles.flex]}>Explorar centralitas en segundo plano</Text>
        <Switch testID="did-sweep-background" value={enabled} onValueChange={(on) => guard('background setting not saved', () => setBackgroundSweepEnabled(on))} />
      </View>
      {status ? (
        <Text testID="did-sweep-status" style={styles.note}>
          {status}
        </Text>
      ) : null}
      {overview && overview.present.length === 0 ? <Text style={styles.note}>Primero detecta los sensores para saber qué centralitas hay.</Text> : null}
      {rows.map((row) => (
        <UnitRow
          key={row.ecu}
          row={row}
          open={expanded === row.ecu}
          onToggle={() => setExpanded((e) => (e === row.ecu ? null : row.ecu))}
          onFirst={() => guard('order not saved', () => setSweepOrder(moveUnitFirst(overview?.order ?? [], row.ecu)))}
          onReset={() => guard('unit not reset', async () => {
            await resetSweepUnit(LOCAL_VEHICLE_ID, row.ecu);
            if (enabled && connected) await resumeBackgroundSweep(); // the reset unit is pending again
          })}
          busy={running}
        />
      ))}
      {running ? (
        <PressableScale testID="did-sweep-pause" onPress={pauseBackgroundSweep} style={styles.secondary}>
          <Text style={styles.label}>Pausar</Text>
        </PressableScale>
      ) : (
        <PressableScale
          testID="did-sweep-start"
          disabled={!canStart}
          accessibilityState={{ disabled: !canStart }}
          onPress={() => void resumeBackgroundSweep()}
          style={[styles.secondary, !canStart && styles.disabled]}
        >
          <Text style={styles.label}>{pauseReason === 'user' ? 'Reanudar' : 'Explorar ahora'}</Text>
        </PressableScale>
      )}
      {!connected ? <Text style={styles.note}>Conecta el adaptador para explorar.</Text> : null}
      {discoveryRunning ? <Text style={styles.note}>Espera a que termine la detección de sensores.</Text> : null}
      {!driving && !running ? (
        <View style={styles.form}>
          <Text style={styles.label}>Rango propio (opcional, hasta 4096 códigos)</Text>
          <View style={styles.formRow}>
            <TextInput testID="did-sweep-range-ecu" style={styles.input} placeholder="7E0" placeholderTextColor={colors.muted} autoCapitalize="characters" value={form.ecu} onChangeText={(ecu) => setForm((f) => ({ ...f, ecu }))} />
            <TextInput testID="did-sweep-range-start" style={styles.input} placeholder="1100" placeholderTextColor={colors.muted} autoCapitalize="characters" value={form.start} onChangeText={(v) => setForm((f) => ({ ...f, start: v }))} />
            <TextInput testID="did-sweep-range-end" style={styles.input} placeholder="11FF" placeholderTextColor={colors.muted} autoCapitalize="characters" value={form.end} onChangeText={(v) => setForm((f) => ({ ...f, end: v }))} />
          </View>
          <PressableScale testID="did-sweep-range-add" disabled={!canStart} accessibilityState={{ disabled: !canStart }} onPress={addRange} style={[styles.secondary, !canStart && styles.disabled]}>
            <Text style={styles.label}>Explorar rango</Text>
          </PressableScale>
          {formError ? <Text style={styles.warn}>{formError}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

interface UnitRowProps {
  readonly row: SweepUnitRow;
  readonly open: boolean;
  readonly busy: boolean;
  onToggle(): void;
  onFirst(): void;
  onReset(): void;
}

function UnitRow({ row, open, busy, onToggle, onFirst, onReset }: UnitRowProps): React.JSX.Element {
  const overview = useDidSweepStore((s) => s.overview);
  const hits = useMemo(() => (overview?.hits ?? []).filter((h) => h.ecu.toUpperCase() === row.ecu), [overview, row.ecu]);
  const ranges = useMemo(() => (open ? rangeSummary(row.ecu, overview?.progress ?? [], hits) : null), [open, row.ecu, overview, hits]);
  const state = SWEEP_STATE_LABELS[row.state];
  return (
    <View testID={`did-sweep-unit-${row.ecu}`} style={styles.unit}>
      <PressableScale
        testID={`did-sweep-row-${row.ecu}`}
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${row.name}: ${row.pct} %, ${row.hits} respuestas, ${state}`}
        onPress={onToggle}
        style={styles.row}
      >
        <Text style={[styles.label, styles.flex]} numberOfLines={1}>
          {row.name}
        </Text>
        <Text testID={`did-sweep-row-text-${row.ecu}`} style={styles.note}>{`${row.pct} % · ${row.hits} resp. · ${state}`}</Text>
      </PressableScale>
      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${row.pct}%` }]} />
      </View>
      {open ? (
        <View testID={`did-sweep-detail-${row.ecu}`} style={styles.detail}>
          {hits.slice(0, MAX_LISTED_HITS).map((h) => (
            <Text key={h.did} style={styles.mono}>
              {`0x${h.did}: ${h.hex.length > HIT_HEX_CHARS ? `${h.hex.slice(0, HIT_HEX_CHARS)}…` : h.hex}${h.session === '03' ? ' (sesión ampliada)' : ''}`}
            </Text>
          ))}
          {hits.length > MAX_LISTED_HITS ? <Text style={styles.note}>{`y ${hits.length - MAX_LISTED_HITS} más`}</Text> : null}
          {hits.length === 0 ? <Text style={styles.note}>Sin respuestas todavía.</Text> : null}
          {ranges?.lines.map((l) => (
            <Text key={l} style={styles.mono}>
              {l}
            </Text>
          ))}
          {ranges ? (
            <Text testID={`did-sweep-ranges-${row.ecu}`} style={styles.note}>
              {[
                ranges.more > 0 ? `y ${ranges.more} rangos más` : null,
                `${ranges.quietComplete} rangos completos sin respuestas`,
                `${ranges.untouched} sin empezar`
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          ) : null}
          {row.state !== 'absent' ? (
            <View style={styles.formRow}>
              <PressableScale testID={`did-sweep-first-${row.ecu}`} onPress={onFirst} style={[styles.secondary, styles.flex]}>
                <Text style={styles.label}>Primero</Text>
              </PressableScale>
              <PressableScale
                testID={`did-sweep-reset-${row.ecu}`}
                disabled={busy}
                accessibilityState={{ disabled: busy }}
                onPress={onReset}
                style={[styles.secondary, styles.flex, busy && styles.disabled]}
              >
                <Text style={styles.label}>Reiniciar</Text>
              </PressableScale>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  title: { color: colors.fg, fontSize: typography.body, fontWeight: '700' },
  label: { color: colors.fg, fontSize: typography.body },
  note: { color: colors.muted, fontSize: typography.caption },
  warn: { color: colors.warn, fontSize: typography.caption },
  mono: { color: colors.muted, fontSize: typography.caption, fontFamily: 'monospace' },
  flex: { flex: 1 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: touch.minTarget },
  unit: { gap: spacing.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    minHeight: touch.minTarget
  },
  detail: { gap: spacing.xs, paddingHorizontal: spacing.sm },
  barTrack: { height: spacing.xs, backgroundColor: colors.surface2, borderRadius: radii.sm, overflow: 'hidden' },
  barFill: { height: spacing.xs, backgroundColor: colors.accent },
  form: { gap: spacing.xs },
  formRow: { flexDirection: 'row', gap: spacing.sm },
  input: {
    flex: 1,
    minHeight: touch.minTarget,
    color: colors.fg,
    fontSize: typography.body,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm
  },
  secondary: {
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.md,
    minHeight: touch.minTarget,
    alignItems: 'center',
    justifyContent: 'center'
  },
  disabled: { opacity: 0.5 }
});
