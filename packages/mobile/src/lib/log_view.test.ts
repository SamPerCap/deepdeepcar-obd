/**
 * SPEC 0029 (contract §5.1) — log_view.ts: pure presentation helpers
 * (filterLogs/formatLogsForShare) plus the LOG_FILTERS/FILTER_LABELS constants
 * consumed by LogsScreen's filter chips.
 */
import { filterLogs, formatLogsForShare, LOG_FILTERS, FILTER_LABELS } from './log_view';
import type { StoredLogEntry } from '@/services/log_repository';

const LOGS: StoredLogEntry[] = [
  { id: 3, level: 'error', tag: 'ble_scanner', message: 'connect failed', timestamp: 300 },
  { id: 2, level: 'info', tag: 'connection_session', message: 'session established', timestamp: 200 },
  { id: 1, level: 'error', tag: 'useConnection', message: 'reconnect failed', timestamp: 100 }
];

describe('filterLogs (CA5)', () => {
  it('returns all entries, in the same DESC order, when filter is "ALL"', () => {
    expect(filterLogs(LOGS, 'ALL')).toEqual(LOGS);
  });

  it('keeps only entries matching the level and preserves DESC order', () => {
    const result = filterLogs(LOGS, 'error');

    expect(result.map((l) => l.id)).toEqual([3, 1]);
  });

  it('returns an empty array when no entry matches the filter', () => {
    expect(filterLogs(LOGS, 'debug')).toEqual([]);
  });
});

describe('formatLogsForShare', () => {
  it('includes the message and tag of every visible entry', () => {
    const text = formatLogsForShare(LOGS);

    for (const l of LOGS) {
      expect(text).toContain(l.message);
      expect(text).toContain(l.tag);
    }
  });

  it('includes the JSON of meta when an entry has it', () => {
    const withMeta: StoredLogEntry[] = [
      { id: 1, level: 'error', tag: 'ble_scanner', message: 'connect failed', meta: { address: 'AA' }, timestamp: 100 }
    ];

    const text = formatLogsForShare(withMeta);

    expect(text).toContain(JSON.stringify({ address: 'AA' }));
  });

  it('joins entries with newlines, producing N-1 line breaks for N entries', () => {
    const text = formatLogsForShare(LOGS);

    expect(text.split('\n')).toHaveLength(LOGS.length);
  });

  it('returns an empty string for an empty list', () => {
    expect(formatLogsForShare([])).toBe('');
  });
});

describe('LOG_FILTERS / FILTER_LABELS', () => {
  it('LOG_FILTERS covers ALL + the 4 log levels', () => {
    expect(LOG_FILTERS).toEqual(['ALL', 'debug', 'info', 'warn', 'error']);
  });

  it('FILTER_LABELS has a label for every value in LOG_FILTERS', () => {
    for (const f of LOG_FILTERS) {
      expect(typeof FILTER_LABELS[f]).toBe('string');
      expect(FILTER_LABELS[f].length).toBeGreaterThan(0);
    }
  });
});
