import type { LogLevel, StoredLogEntry } from '@/services/log_repository';

export type LevelFilter = LogLevel | 'ALL';
export const LOG_FILTERS: readonly LevelFilter[] = ['ALL', 'debug', 'info', 'warn', 'error'];
export const FILTER_LABELS: Record<LevelFilter, string> = {
  ALL: 'Todos',
  debug: 'Debug',
  info: 'Info',
  warn: 'Warn',
  error: 'Error',
};

/** Filters by level PRESERVING the order (the repo already returns DESC = most recent first). */
export function filterLogs(logs: StoredLogEntry[], filter: LevelFilter): StoredLogEntry[] {
  return filter === 'ALL' ? logs : logs.filter((l) => l.level === filter);
}

/** Plain text to share (RF6): one line per entry, in the same order received. */
export function formatLogsForShare(logs: StoredLogEntry[]): string {
  return logs.map(formatLine).join('\n');
}

function formatLine(l: StoredLogEntry): string {
  const meta = l.meta ? ` ${JSON.stringify(l.meta)}` : '';
  return `${new Date(l.timestamp).toISOString()} [${l.level.toUpperCase()}] ${l.tag}: ${l.message}${meta}`;
}
