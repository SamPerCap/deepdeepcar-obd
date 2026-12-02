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

/** Filtra por nivel PRESERVANDO el orden (el repo ya devuelve DESC = más reciente primero). */
export function filterLogs(logs: StoredLogEntry[], filter: LevelFilter): StoredLogEntry[] {
  return filter === 'ALL' ? logs : logs.filter((l) => l.level === filter);
}

/** Texto plano para compartir (RF6): una línea por entrada, en el mismo orden recibido. */
export function formatLogsForShare(logs: StoredLogEntry[]): string {
  return logs.map(formatLine).join('\n');
}

function formatLine(l: StoredLogEntry): string {
  const meta = l.meta ? ` ${JSON.stringify(l.meta)}` : '';
  return `${new Date(l.timestamp).toISOString()} [${l.level.toUpperCase()}] ${l.tag}: ${l.message}${meta}`;
}
