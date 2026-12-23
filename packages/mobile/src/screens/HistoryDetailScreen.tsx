import React, { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import type { HistoryDetailScreenProps } from '@/navigation/types';
import { RecordingReplay } from '@/components/RecordingReplay';
import { deleteRecording, listRecordings, loadRecordingTrace } from '@/services/session_recording_repository';
import { deleteHistoryEvent, loadHistoryEvent, type HistoryEventDetail } from '@/services/history_repository';
import { exportRecording } from '@/services/trace_export';
import { exportHealthReport } from '@/services/report_export';
import { decodePidData } from '@/services/sensor_reader';
import { ecuLabel, type DtcReport } from '@/application/services/dtc_service';
import type { HealthCheckResult } from '@/application/services/health_check_service';
import { analyzeTrace, type TraceAnalysis } from '@/lib/trace_series';
import { dateTimeLabel, HISTORY_KIND_TITLES, REPORT_SECTION_LABELS, formatDuration, type HistoryKind } from '@/lib/history_timeline';
import { trafficBadge, severityBadge } from '@/lib/status_badge';
import { DTC_DISCLAIMER, formatValue } from '@/lib/health_view';
import { sortDtcs } from '@/lib/dtc_advice';
import { groupDtcsByUnit } from '@/lib/unit_dtc_view';
import { humanizeError } from '@/lib/humanize_error';
import { errorMeta } from '@/lib/error_meta';
import { logError } from '@/lib/logger';
import { colors, spacing, radii, fonts, typography, touch } from '@/theme/tokens';
import { dtcDetailText } from '@/lib/dtc_detail';

type Loaded =
  | { kind: 'recording'; startedAt: number; durationMs: number; frameCount: number; analysis: TraceAnalysis }
  | HistoryEventDetail;

async function loadDetail(kind: HistoryKind, id: number): Promise<Loaded> {
  if (kind === 'recording') {
    const [trace, list] = await Promise.all([loadRecordingTrace(id), listRecordings()]);
    const summary = list.find((r) => r.id === id);
    const last = trace.frames[trace.frames.length - 1];
    return {
      kind: 'recording',
      startedAt: summary?.startedAt ?? 0,
      durationMs: summary?.durationMs ?? last?.tMs ?? 0,
      frameCount: trace.frames.length,
      analysis: analyzeTrace(trace)
    };
  }
  return loadHistoryEvent(id);
}

const EMPTY_REPORT = { dtc: null, preItv: null, usedCar: null, health: null, drift: null };

/** UI step 3 — detail of a History entry: replay, check results or codes with freeze frame. */
export function HistoryDetailScreen({ route, navigation }: HistoryDetailScreenProps): React.JSX.Element {
  const { kind, id } = route.params;
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    loadDetail(kind, id)
      .then((d) => mounted.current && setData(d))
      .catch((e: unknown) => {
        logError('HistoryDetail', 'load failed', errorMeta(e));
        if (mounted.current) setError(humanizeError(e));
      });
    return () => {
      mounted.current = false;
    };
  }, [kind, id]);

  const run = (fn: () => Promise<void>, after?: () => void) => async () => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      after?.();
    } catch (e) {
      logError('HistoryDetail', 'action failed', errorMeta(e));
      if (mounted.current) setError(humanizeError(e));
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const remove = run(() => (kind === 'recording' ? deleteRecording(id) : deleteHistoryEvent(id)), () => navigation.goBack());
  const exportAction: (() => Promise<void>) | null =
    data?.kind === 'recording'
      ? () => exportRecording(id)
      : data?.kind === 'health_check'
        ? () => exportHealthReport({ ...EMPTY_REPORT, health: data.result })
        : data?.kind === 'dtc_read'
          ? () => exportHealthReport({ ...EMPTY_REPORT, dtc: data.report })
          : null;
  const exportLabel = data?.kind === 'recording' ? 'Exportar traza (anonimizada)' : 'Exportar PDF (VIN parcial)';

  return (
    <ScrollView testID="history-detail" style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.title} accessibilityRole="header">
        {HISTORY_KIND_TITLES[kind]}
      </Text>
      {data ? <Text style={styles.muted}>{dateTimeLabel('startedAt' in data ? data.startedAt : data.createdAt, Date.now())}</Text> : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {!data && !error ? <Text style={styles.muted}>Cargando…</Text> : null}
      {data?.kind === 'recording' ? (
        <>
          <Text style={styles.muted}>
            {formatDuration(data.durationMs)} · {data.frameCount} tramas · {data.analysis.parameterCount} parámetros leídos
          </Text>
          <RecordingReplay durationMs={data.durationMs} series={data.analysis.series} />
        </>
      ) : null}
      {data?.kind === 'health_check' ? <HealthCheckDetail result={data.result} /> : null}
      {data?.kind === 'dtc_read' ? <DtcDetail report={data.report} /> : null}
      {data?.kind === 'report' ? (
        <View testID="detail-report" style={styles.card}>
          <Text style={styles.label}>Secciones incluidas</Text>
          {data.sections.map((s) => (
            <Text key={s} style={styles.body}>
              {REPORT_SECTION_LABELS[s] ?? s}
            </Text>
          ))}
          <Text style={styles.muted}>El PDF se compartió en su momento; no se guarda copia en el móvil.</Text>
        </View>
      ) : null}
      {data ? (
        <View style={styles.actions}>
          {exportAction ? (
            <PressableScale testID="detail-export" accessibilityRole="button" disabled={busy} onPress={() => void run(exportAction)()} style={styles.button}>
              <Text style={styles.buttonLabel}>{exportLabel}</Text>
            </PressableScale>
          ) : null}
          <PressableScale testID="detail-delete" accessibilityRole="button" disabled={busy} onPress={() => void remove()} style={[styles.button, styles.danger]}>
            <Text style={[styles.buttonLabel, { color: colors.danger }]}>Borrar del historial</Text>
          </PressableScale>
        </View>
      ) : null}
    </ScrollView>
  );
}

function HealthCheckDetail({ result }: { result: HealthCheckResult }): React.JSX.Element {
  const verdict = trafficBadge(result.verdict);
  return (
    <View testID="detail-health" style={styles.section}>
      <Text style={[styles.label, { color: verdict.color }]}>
        {verdict.icon} Veredicto: {verdict.word} · {result.sampleCount} muestras
      </Text>
      {result.checks.map((c) => {
        const b = trafficBadge(c.traffic);
        return (
          <View key={c.id} style={styles.card} accessibilityLabel={`${c.label}: ${b.word}. ${c.message}`}>
            <Text style={styles.label}>{c.label}</Text>
            <Text style={[styles.body, { color: b.color }]}>
              {b.icon} {b.word}
            </Text>
            <Text style={styles.body}>{c.message}</Text>
          </View>
        );
      })}
    </View>
  );
}

function DtcDetail({ report }: { report: DtcReport }): React.JSX.Element {
  return (
    <View testID="detail-dtc" style={styles.section}>
      {report.dtcs.length === 0 ? <Text style={styles.body}>No había averías registradas ni pendientes.</Text> : null}
      {report.units !== undefined
        ? groupDtcsByUnit(report)
            .filter((g) => g.note)
            .map((g) => (
              <Text key={g.key} testID={`detail-dtc-unit-${g.key}`} style={styles.body}>
                {g.title}: {g.note}
              </Text>
            ))
        : null}
      {sortDtcs(report.dtcs).map((d) => {
        const b = severityBadge(d.severity);
        const ecu = d.unitName ?? ecuLabel(d.ecu);
        return (
          <View key={`${d.code}-${d.status}-${d.ecu ?? ''}`} style={styles.card}>
            <Text style={styles.label}>
              {d.udsCode ?? d.code} · {d.status === 'stored' ? 'confirmado' : 'pendiente'}
              {ecu ? ` · ${ecu}` : ''}
            </Text>
            <Text style={styles.body}>{dtcDetailText(d)}</Text>
            <Text style={[styles.body, { color: b.color }]}>
              {b.icon} {b.word}
            </Text>
          </View>
        );
      })}
      {report.freezeFrame && report.freezeFrame.values.length > 0 ? (
        <View testID="detail-freeze-frame" style={styles.card}>
          <Text style={styles.label}>Condiciones al registrar {report.freezeFrame.dtc?.code ?? ''} (freeze frame)</Text>
          {report.freezeFrame.values.map((v) => {
            const code = v.pid.toString(16).toUpperCase().padStart(2, '0');
            const decoded = decodePidData(code, v.data);
            return (
              <Text key={v.pid} style={styles.body}>
                {decoded ? `${decoded.name}: ${formatValue(decoded.value, decoded.unit)}` : `PID ${code}: ${v.data.toString('hex')}`}
              </Text>
            );
          })}
        </View>
      ) : null}
      {report.errors.map((e) => (
        <Text key={e.mode} style={styles.error}>
          Modo {e.mode}: {e.error}
        </Text>
      ))}
      <Text style={styles.muted}>{DTC_DISCLAIMER}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.md },
  title: { color: colors.fg, fontFamily: fonts.display, fontSize: typography.title },
  section: { gap: spacing.sm },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.md, padding: spacing.md, gap: spacing.xs },
  label: { color: colors.fg, fontSize: typography.body, fontWeight: '600' },
  body: { color: colors.fg, fontSize: typography.body },
  muted: { color: colors.muted, fontSize: typography.caption },
  error: { color: colors.danger, fontSize: typography.body },
  actions: { gap: spacing.sm, marginTop: spacing.md },
  button: {
    minHeight: touch.minTarget,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: radii.md,
    borderColor: colors.accent,
    borderWidth: StyleSheet.hairlineWidth,
    backgroundColor: colors.surface,
    padding: spacing.md
  },
  danger: { borderColor: colors.danger },
  buttonLabel: { color: colors.accent, fontSize: typography.body }
});
