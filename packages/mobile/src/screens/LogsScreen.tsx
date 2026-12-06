import React, { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, Share, StyleSheet } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { EmptyState } from '@/components/ui/EmptyState';
import { getRecentLogs, purgeOld, type StoredLogEntry, type LogLevel } from '@/services/log_repository';
import {
  filterLogs,
  formatLogsForShare,
  LOG_FILTERS,
  FILTER_LABELS,
  type LevelFilter,
} from '@/lib/log_view';
import { exportDiagnosticsBundle, type ExportMode } from '@/services/diagnostics_export';
import { exportLatestTrip } from '@/services/trip_export';
import { errorMeta } from '@/lib/error_meta';
import { logError } from '@/lib/logger';
import type { LogsScreenProps } from '@/navigation/types';
import { colors, spacing, radii, fonts, typography } from '@/theme/tokens';

/** How many records are loaded from disk for the viewer. */
const LOG_VIEW_LIMIT = 200;

/** Level chip color per LogLevel (Revlink tokens, no raw hex). */
function levelColor(level: LogLevel): string {
  if (level === 'error') return colors.danger;
  if (level === 'warn') return colors.warn;
  if (level === 'info') return colors.accent;
  return colors.muted;
}

/** One log row: time + tag + message + level chip. */
function LogRow({ log }: { log: StoredLogEntry }): React.JSX.Element {
  const base = `logs-row-${log.id}`;
  return (
    <View testID={base} style={styles.row}>
      <View style={styles.rowHead}>
        <Text testID={`${base}-time`} style={styles.rowTime}>
          {new Date(log.timestamp).toLocaleTimeString()}
        </Text>
        <Text testID={`${base}-tag`} style={styles.rowTag}>
          {log.tag}
        </Text>
        <Text testID={`${base}-level`} style={[styles.rowLevel, { color: levelColor(log.level) }]}>
          {log.level.toUpperCase()}
        </Text>
      </View>
      <Text testID={`${base}-message`} style={styles.rowMessage}>
        {log.message}
      </Text>
    </View>
  );
}

/**
 * "Registros" screen (SPEC 0029, RF5/RF6): on-device viewer of the structured log.
 * Loads the latest SQLite records on mount (resilient repo), filters by
 * level with chips and exports plain text via core Share. Pure presentation;
 * optional `navigation` so it mounts in tests without a navigator (Home/Settings pattern).
 */
export function LogsScreen(_props?: Partial<LogsScreenProps>): React.JSX.Element {
  const [logs, setLogs] = useState<StoredLogEntry[]>([]);
  const [filter, setFilter] = useState<LevelFilter>('ALL');
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return; // load + startup purge exactly once
    startedRef.current = true;
    void getRecentLogs(LOG_VIEW_LIMIT).then(setLogs);
    void purgeOld(); // RF2: startup purge (housekeeping, never throws)
  }, []);

  const visibleLogs = filterLogs(logs, filter);

  const handleReload = (): void => {
    void getRecentLogs(LOG_VIEW_LIMIT).then(setLogs);
  };

  const handleShare = (): void => {
    void Share.share({ message: formatLogsForShare(visibleLogs) });
  };

  // SPEC 0054 RF8: logs + last trace, anonymized, in a single JSON. 'new' carries only
  // what the previous export did not; 'all' re-exports everything retained.
  const handleExportBundle = (mode: ExportMode): void => {
    void exportDiagnosticsBundle(mode).catch((error: unknown) =>
      logError('LogsScreen', 'diagnostics export failed', errorMeta(error))
    );
  };

  // SPEC 0069 RF5: the latest trip as a separate `ddc-trip` file.
  const handleExportTrip = (): void => {
    void exportLatestTrip().catch((error: unknown) => logError('LogsScreen', 'trip export failed', errorMeta(error)));
  };

  return (
    <View testID="logs-screen" style={styles.screen}>
      <View testID="logs-filters" style={styles.filters}>
        {LOG_FILTERS.map((f) => (
          <PressableScale
            key={f}
            testID={`logs-filter-${f}`}
            accessibilityRole="button"
            onPress={() => setFilter(f)}
            style={[styles.chip, f === filter && styles.chipActive]}
          >
            <Text style={[styles.chipLabel, f === filter && styles.chipLabelActive]}>{FILTER_LABELS[f]}</Text>
          </PressableScale>
        ))}
      </View>
      <View style={styles.actions}>
        <PressableScale testID="logs-reload-button" accessibilityRole="button" onPress={handleReload} style={styles.actionButton}>
          <Text style={styles.actionLabel}>Refrescar</Text>
        </PressableScale>
        <PressableScale
          testID="logs-share-button"
          accessibilityRole="button"
          disabled={visibleLogs.length === 0}
          onPress={handleShare}
          style={[styles.actionButton, visibleLogs.length === 0 && styles.actionButtonDisabled]}
        >
          <Text style={styles.actionLabel}>Compartir registros</Text>
        </PressableScale>
        <PressableScale testID="logs-export-bundle-button" accessibilityRole="button" onPress={() => handleExportBundle('new')} style={styles.actionButton}>
          <Text style={styles.actionLabel}>Exportar nuevo</Text>
        </PressableScale>
        <PressableScale testID="logs-export-all-button" accessibilityRole="button" onPress={() => handleExportBundle('all')} style={styles.actionButton}>
          <Text style={styles.actionLabel}>Exportar todo</Text>
        </PressableScale>
        <PressableScale testID="logs-export-trip-button" accessibilityRole="button" onPress={handleExportTrip} style={styles.actionButton}>
          <Text style={styles.actionLabel}>Exportar último viaje</Text>
        </PressableScale>
      </View>
      {visibleLogs.length === 0 ? (
        <EmptyState testID="logs-empty" compact icon="document-text-outline" title="Sin registros" />
      ) : (
        <ScrollView testID="logs-list" contentContainerStyle={styles.list}>
          {visibleLogs.map((l) => (
            <LogRow key={l.id} log={l} />
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    padding: spacing.lg,
  },
  chip: {
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  chipActive: {
    backgroundColor: colors.accentDim,
    borderColor: colors.accentLine,
  },
  chipLabel: {
    color: colors.muted,
    fontFamily: fonts.mono,
    fontSize: typography.caption,
  },
  chipLabelActive: {
    color: colors.accent,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap', // four actions: 2x2 on a phone instead of four squeezed labels
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  actionButton: {
    flexGrow: 1,
    flexBasis: '45%',
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.md,
    alignItems: 'center',
  },
  actionButtonDisabled: {
    opacity: 0.5,
  },
  actionLabel: {
    color: colors.fg,
    fontSize: typography.caption,
  },

  list: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  row: {
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radii.sm,
    padding: spacing.md,
    gap: spacing.xs,
  },
  rowHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  rowTime: {
    color: colors.muted,
    fontFamily: fonts.mono,
    fontSize: typography.caption,
  },
  rowTag: {
    flex: 1,
    color: colors.accent,
    fontFamily: fonts.mono,
    fontSize: typography.caption,
  },
  rowLevel: {
    fontFamily: fonts.mono,
    fontSize: typography.caption,
  },
  rowMessage: {
    color: colors.fg,
    fontSize: typography.caption,
  }
});
