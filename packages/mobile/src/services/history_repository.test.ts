/** UI step 3 — History repository (mocked SQL, baseline_repository.test pattern). */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));
const mockExec = jest.fn();
jest.mock('@/db/database', () => ({
  initConnectionTables: jest.fn(async () => undefined),
  execAsync: (...a: unknown[]) => mockExec(...a)
}));

import {
  saveDtcReadEvent,
  saveHealthCheckEvent,
  saveReportEvent,
  listHistoryEvents,
  loadHistoryEvent,
  deleteHistoryEvent,
  MAX_HISTORY_EVENTS
} from './history_repository';
import type { DtcReport } from '@/application/services/dtc_service';

beforeEach(() => mockExec.mockReset());

const report: DtcReport = {
  dtcs: [{ code: 'P0301', system: 'P', generic: true, status: 'stored' } as DtcReport['dtcs'][number]],
  freezeFrame: { dtc: null, values: [{ pid: 0x0d, data: Buffer.from([0x32]) }] },
  errors: []
};

describe('history_repository', () => {
  it('saves a fault-code read with summary and payload, and purges with the cap', async () => {
    mockExec.mockResolvedValueOnce({ insertId: 7, rows: { _array: [] } }).mockResolvedValueOnce({ rows: { _array: [] } });
    await expect(saveDtcReadEvent(report, 1000)).resolves.toBe(7);
    const [sql, params] = mockExec.mock.calls[0];
    expect(sql).toMatch(/INSERT INTO history_events/);
    expect(params[0]).toBe('dtc_read');
    expect(params[1]).toBe(1000);
    expect(JSON.parse(params[2])).toEqual({ stored: 1, pending: 0, freezeFrame: true, errors: 0 });
    expect(JSON.parse(params[3]).freezeFrame.values[0]).toEqual({ pid: 0x0d, hex: '32' });
    expect(mockExec.mock.calls[1][0]).toMatch(/DELETE FROM history_events/);
    expect(mockExec.mock.calls[1][1]).toEqual([MAX_HISTORY_EVENTS]);
  });

  it('saving never throws (returns null on SQL failure)', async () => {
    mockExec.mockRejectedValue(new Error('sql'));
    await expect(saveHealthCheckEvent({ verdict: 'green', sampleCount: 1, checks: [] })).resolves.toBeNull();
  });

  it('report: without payload', async () => {
    mockExec.mockResolvedValue({ insertId: 1, rows: { _array: [] } });
    await saveReportEvent(['dtc'], 5);
    expect(mockExec.mock.calls[0][1]).toEqual(['report', 5, JSON.stringify({ sections: ['dtc'] }), null]);
  });

  it('lists and skips corrupt rows', async () => {
    mockExec.mockResolvedValueOnce({
      rows: { _array: [
        { id: 1, kind: 'report', created_at: 9, summary_json: '{"sections":["dtc"]}' },
        { id: 2, kind: 'report', created_at: 8, summary_json: '{roto' }
      ] }
    });
    await expect(listHistoryEvents()).resolves.toEqual([{ id: 1, kind: 'report', createdAt: 9, summary: { sections: ['dtc'] } }]);
  });

  it('loads the fault-code detail rebuilding the Buffers, and throws if it does not exist', async () => {
    mockExec.mockResolvedValueOnce({ insertId: 1, rows: { _array: [] } }).mockResolvedValueOnce({ rows: { _array: [] } });
    await saveDtcReadEvent(report, 1);
    const payload = mockExec.mock.calls[0][1][3];
    mockExec.mockResolvedValueOnce({ rows: { _array: [{ id: 1, kind: 'dtc_read', created_at: 1, summary_json: '{}', payload_json: payload }] } });
    const d = await loadHistoryEvent(1);
    expect(d.kind).toBe('dtc_read');
    if (d.kind === 'dtc_read') expect(d.report.freezeFrame!.values[0].data.equals(Buffer.from([0x32]))).toBe(true);
    mockExec.mockResolvedValueOnce({ rows: { _array: [] } });
    await expect(loadHistoryEvent(99)).rejects.toThrow(/not found/);
  });

  it('deletes by id', async () => {
    mockExec.mockResolvedValue({ rows: { _array: [] } });
    await deleteHistoryEvent(3);
    expect(mockExec.mock.calls[0]).toEqual(['DELETE FROM history_events WHERE id = ?', [3]]);
  });
});
