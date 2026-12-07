import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import {
  estimateSweepSeconds,
  formatSweepEstimate,
  InvalidSweepRangeError,
  parseCustomRange,
  planSweep,
  plannedRequests,
  type CustomRange,
  type SweepProgress
} from '@/application/services/did_sweep_plan';
import { cancelDidSweep, startDidSweep, sweepRanges } from '@/services/did_sweep_runner';
import { loadSweepProgress } from '@/services/did_sweep_repository';
import { presentUnits } from '@/services/health_actions';
import { LOCAL_VEHICLE_ID } from '@/config/vehicle';
import { useDidSweepStore } from '@/store/did_sweep_store';
import { useDeviceStore } from '@/store/device_store';
import { useDrivingRestricted } from '@/store/driving_store';
import { DRIVING_BLOCKED_MESSAGE } from '@/lib/driving_mode';
import { sweepUnitLabel } from '@/lib/did_sweep_format';
import { useKeepAwakeWhile } from '@/hooks/useKeepAwakeWhile';
import { errorMeta } from '@/lib/error_meta';
import { logWarn } from '@/lib/logger';
import { colors, radii, spacing, touch, typography } from '@/theme/tokens';

interface Loaded {
  readonly units: string[];
  readonly progress: SweepProgress[];
}

/**
 * SPEC 0065 RF6 — «Exploración de centralitas» (Settings → Opciones avanzadas). The user picks the
 * present units and starts a read-only sweep; it pauses when driving starts (unless co-pilot mode)
 * and when this screen unmounts, and «Continuar» resumes from the stored progress.
 */
export function DidSweepSection({ discoveryRunning = false }: { discoveryRunning?: boolean } = {}): React.JSX.Element {
  const connected = useDeviceStore((s) => s.activeSession !== null);
  const driving = useDrivingRestricted();
  const running = useDidSweepStore((s) => s.running);
  const live = useDidSweepStore((s) => s.units);
  const summaries = useDidSweepStore((s) => s.summaries);
  const message = useDidSweepStore((s) => s.message);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [custom, setCustom] = useState<CustomRange[]>([]);
  const [form, setForm] = useState({ ecu: '', start: '', end: '' });
  const [formError, setFormError] = useState<string | null>(null);
  const [progressFailed, setProgressFailed] = useState(false);

  useKeepAwakeWhile(running, 'did-sweep');

  // Reload units and stored progress on mount and after every run.
  useEffect(() => {
    if (running) return undefined;
    let alive = true;
    const units = presentUnits().catch((error: unknown) => {
      logWarn('did_sweep', 'present units not loaded', errorMeta(error));
      return [] as string[];
    });
    const progress = loadSweepProgress(LOCAL_VEHICLE_ID).then(
      (rows) => ({ rows, failed: false }),
      (error: unknown) => {
        logWarn('did_sweep', 'sweep progress not loaded', errorMeta(error));
        return { rows: [] as SweepProgress[], failed: true };
      }
    );
    void Promise.all([units, progress]).then(([u, p]) => {
      if (!alive) return;
      setLoaded({ units: u, progress: p.rows });
      setProgressFailed(p.failed);
    });
    return () => {
      alive = false;
    };
  }, [running]);

  // RF3/AC7: a sweep pauses as soon as driving starts; leaving the screen pauses it too (§12).
  useEffect(() => {
    if (driving && running) cancelDidSweep('driving');
  }, [driving, running]);
  useEffect(() => () => cancelDidSweep('unmount'), []);

  const isSelected = useCallback((ecu: string) => selected[ecu] !== false, [selected]);
  const chosen = useMemo(() => (loaded?.units ?? []).filter(isSelected), [loaded, isSelected]);
  const remaining = useMemo(() => {
    const out: Record<string, number> = {};
    for (const u of loaded?.units ?? []) out[u] = plannedRequests(planSweep([u], sweepRanges([u]), loaded?.progress ?? [], { custom }));
    return out;
  }, [loaded, custom]);
  const hasProgress = (loaded?.progress ?? []).some((p) => chosen.includes(p.ecu) && p.doneUntil >= p.start);
  const left = chosen.reduce((n, u) => n + (remaining[u] ?? 0), 0);
  const canStart = connected && !driving && !running && !discoveryRunning && !progressFailed && chosen.length > 0;

  const start = (rescan: boolean): void => {
    void startDidSweep(chosen, { rescan, custom });
  };

  const addRange = (): void => {
    try {
      const range = parseCustomRange(form.ecu || chosen[0] || '', form.start, form.end);
      if (!(loaded?.units ?? []).includes(range.ecu)) throw new InvalidSweepRangeError('Esa centralita no está entre las detectadas.');
      setCustom((c) => [...c, range]);
      setSelected((s) => ({ ...s, [range.ecu]: true }));
      setForm({ ecu: '', start: '', end: '' });
      setFormError(null);
    } catch (error) {
      setFormError(error instanceof InvalidSweepRangeError ? error.message : 'Rango no válido.');
    }
  };

  return (
    <View testID="did-sweep" style={styles.section}>
      <Text style={styles.title}>Exploración de centralitas</Text>
      <Text style={styles.note}>
        Pregunta a cada centralita qué datos tiene, uno a uno, solo leyendo. Tarda: se puede pausar y continuar más tarde. Los datos que respondan aparecen en
        «Sensores» y en el paquete de diagnóstico.
      </Text>
      {driving ? (
        <Text testID="did-sweep-driving" style={styles.warn}>
          {DRIVING_BLOCKED_MESSAGE}
        </Text>
      ) : null}
      {!connected ? <Text style={styles.note}>Conecta el adaptador para explorar.</Text> : null}
      {discoveryRunning ? <Text style={styles.note}>Espera a que termine la detección de sensores.</Text> : null}
      {progressFailed ? (
        <Text testID="did-sweep-load-error" style={styles.warn}>
          No se pudo leer el progreso guardado; inténtalo de nuevo más tarde.
        </Text>
      ) : null}
      {loaded && loaded.units.length === 0 ? <Text style={styles.note}>Primero detecta los sensores para saber qué centralitas hay.</Text> : null}
      {(loaded?.units ?? []).map((ecu) => {
        const p = live[ecu];
        const on = isSelected(ecu);
        const pct = p && p.total > 0 ? Math.round((p.done / p.total) * 100) : 0;
        return (
          <View key={ecu} testID={`did-sweep-unit-${ecu}`} style={styles.unit}>
            <PressableScale
              testID={`did-sweep-check-${ecu}`}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on, disabled: running }}
              disabled={running}
              onPress={() => setSelected((s) => ({ ...s, [ecu]: !on }))}
              style={styles.check}
            >
              <Text style={styles.label}>{`${on ? '☑' : '☐'} ${sweepUnitLabel(ecu)}`}</Text>
              <Text style={styles.note}>
                {`${remaining[ecu] ?? 0} códigos por revisar · ${formatSweepEstimate(estimateSweepSeconds(remaining[ecu] ?? 0))} (estimado)`}
              </Text>
            </PressableScale>
            {p ? (
              <View testID={`did-sweep-progress-${ecu}`} accessibilityLabel={`${p.done} de ${p.total}`}>
                <View style={styles.barTrack}>
                  <View style={[styles.barFill, { width: `${pct}%` }]} />
                </View>
                <Text testID={`did-sweep-progress-text-${ecu}`} style={styles.note}>
                  {`${p.done}/${p.total} · ${p.hits} ${p.hits === 1 ? 'respuesta' : 'respuestas'}${p.currentDid ? ` · 0x${p.currentDid}` : ''}`}
                </Text>
              </View>
            ) : null}
          </View>
        );
      })}
      {!driving && !running ? (
        <View style={styles.form}>
          <Text style={styles.label}>Rango propio (opcional, hasta 4096 códigos)</Text>
          <View style={styles.formRow}>
            <TextInput testID="did-sweep-range-ecu" style={styles.input} placeholder="7E0" placeholderTextColor={colors.muted} autoCapitalize="characters" value={form.ecu} onChangeText={(ecu) => setForm((f) => ({ ...f, ecu }))} />
            <TextInput testID="did-sweep-range-start" style={styles.input} placeholder="1100" placeholderTextColor={colors.muted} autoCapitalize="characters" value={form.start} onChangeText={(v) => setForm((f) => ({ ...f, start: v }))} />
            <TextInput testID="did-sweep-range-end" style={styles.input} placeholder="11FF" placeholderTextColor={colors.muted} autoCapitalize="characters" value={form.end} onChangeText={(v) => setForm((f) => ({ ...f, end: v }))} />
          </View>
          <PressableScale testID="did-sweep-range-add" onPress={addRange} style={styles.secondary}>
            <Text style={styles.label}>Añadir rango</Text>
          </PressableScale>
          {formError ? <Text style={styles.warn}>{formError}</Text> : null}
          {custom.map((c) => (
            <Text key={`${c.ecu}-${c.start}-${c.end}`} style={styles.note}>
              {`${sweepUnitLabel(c.ecu)}: 0x${c.start.toString(16).toUpperCase().padStart(4, '0')}-0x${c.end.toString(16).toUpperCase().padStart(4, '0')}`}
            </Text>
          ))}
        </View>
      ) : null}
      {running ? <Text style={styles.note}>Cerrar este apartado o salir de Ajustes pausa la exploración.</Text> : null}
      {running ? (
        <PressableScale testID="did-sweep-cancel" onPress={() => cancelDidSweep('user')} style={styles.primary}>
          <Text style={styles.primaryLabel}>Cancelar</Text>
        </PressableScale>
      ) : (
        <>
          {left > 0 ? (
            <PressableScale testID="did-sweep-start" disabled={!canStart} accessibilityState={{ disabled: !canStart }} onPress={() => start(false)} style={[styles.primary, !canStart && styles.disabled]}>
              <Text style={styles.primaryLabel}>{hasProgress ? 'Continuar' : 'Explorar'}</Text>
            </PressableScale>
          ) : null}
          {hasProgress ? (
            <PressableScale testID="did-sweep-rescan" disabled={!canStart} accessibilityState={{ disabled: !canStart }} onPress={() => start(true)} style={[styles.secondary, !canStart && styles.disabled]}>
              <Text style={styles.label}>Empezar de cero</Text>
            </PressableScale>
          ) : null}
        </>
      )}
      {message ? (
        <Text testID="did-sweep-message" style={styles.note}>
          {message}
        </Text>
      ) : null}
      {summaries.map((s, i) => (
        <Text key={`${i}-${s}`} testID={`did-sweep-summary-${i}`} style={styles.mono}>
          {s}
        </Text>
      ))}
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
  unit: { gap: spacing.xs },
  check: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    minHeight: touch.minTarget,
    justifyContent: 'center'
  },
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
  primary: { backgroundColor: colors.accent, borderRadius: radii.md, minHeight: touch.minTarget, alignItems: 'center', justifyContent: 'center' },
  primaryLabel: { color: colors.bg, fontSize: typography.body, fontWeight: '700' },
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
