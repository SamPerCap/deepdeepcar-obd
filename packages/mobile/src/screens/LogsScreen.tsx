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
import { exportDiagnosticsBundle } from '@/services/diagnostics_export';
import { errorMeta } from '@/lib/error_meta';
import { logError } from '@/lib/logger';
import type { LogsScreenProps } from '@/navigation/types';
import { colors, spacing, radii, fonts, typography } from '@/theme/tokens';

/** Cuántos registros se cargan de disco para el visor. */
const LOG_VIEW_LIMIT = 200;

/** Color del chip de nivel por LogLevel (tokens Revlink, sin hex crudos). */
function levelColor(level: LogLevel): string {
  if (level === 'error') return colors.danger;
  if (level === 'warn') return colors.warn;
  if (level === 'info') return colors.accent;
  return colors.muted;
}

/** Una fila de registro: hora + tag + mensaje + chip de nivel. */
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
 * Pantalla "Registros" (SPEC 0029, RF5/RF6): visor on-device del log estructurado.
 * Carga los últimos registros de SQLite al montar (repo resiliente), filtra por
 * nivel con chips y exporta el texto plano vía Share núcleo. Presentación pura;
 * `navigation` opcional para montar en tests sin navegador (patrón Home/Settings).
 */
export function LogsScreen(_props?: Partial<LogsScreenProps>): React.JSX.Element {
  const [logs, setLogs] = useState<StoredLogEntry[]>([]);
  const [filter, setFilter] = useState<LevelFilter>('ALL');
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return; // carga + purga de arranque exactamente una vez
    startedRef.current = true;
    void getRecentLogs(LOG_VIEW_LIMIT).then(setLogs);
    void purgeOld(); // RF2: purga de arranque (housekeeping, nunca lanza)
  }, []);

  const visibleLogs = filterLogs(logs, filter);

  const handleReload = (): void => {
    void getRecentLogs(LOG_VIEW_LIMIT).then(setLogs);
  };

  const handleShare = (): void => {
    void Share.share({ message: formatLogsForShare(visibleLogs) });
  };

  // SPEC 0054 RF8: logs + última traza, anonimizados, en un único JSON.
  const handleExportBundle = (): void => {
    void exportDiagnosticsBundle().catch((error: unknown) =>
      logError('LogsScreen', 'diagnostics export failed', errorMeta(error))
    );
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
        <PressableScale testID="logs-export-bundle-button" accessibilityRole="button" onPress={handleExportBundle} style={styles.actionButton}>
          <Text style={styles.actionLabel}>Exportar diagnóstico</Text>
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
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  actionButton: {
    flex: 1,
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
