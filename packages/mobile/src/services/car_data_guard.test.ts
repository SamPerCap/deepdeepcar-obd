/** Demo, simulator and another car's data never reach what is stored about the user's car. */
const mockSql: string[] = [];
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logDecision: jest.fn() }));
jest.mock('@/db/database', () => {
  const run = async (sql: string): Promise<unknown> => {
    mockSql.push(sql.trim());
    return { rows: { _array: [], length: 0 }, rowsAffected: 0, insertId: 1 };
  };
  return {
    initConnectionTables: jest.fn(async () => undefined),
    execAsync: jest.fn(run),
    execBatchAsync: jest.fn(async (list: Array<{ sql: string }>) => {
      for (const s of list) await run(s.sql);
    })
  };
});
jest.mock('expo-sqlite', () => ({
  openDatabase: () => ({
    transaction: (cb: (tx: unknown) => void) =>
      cb({
        executeSql: (sql: string, _p: unknown[], ok?: (tx: unknown, r: unknown) => void) => {
          mockSql.push(sql.trim());
          ok?.(null, { rows: { _array: [], length: 0 }, rowsAffected: 0 });
        }
      })
  })
}));

import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import type { DtcReport } from '@/application/services/dtc_service';
import type { HealthCheckResult } from '@/application/services/health_check_service';
import { saveBaselinePoints } from '@/services/baseline_repository';
import { guestReason } from '@/services/car_data_guard';
import { saveDiscoveryReport } from '@/services/discovery_repository';
import type { SweepChunkRecord } from '@/application/services/did_sweep_record';
import { saveSweepChunk } from '@/services/did_sweep_repository';
import { saveDtcReadEvent, saveHealthCheckEvent, saveReportEvent } from '@/services/history_repository';
import { savePedalCalibrations } from '@/services/pedal_calibration_repository';
import { insertReading } from '@/services/storage';
import { startTrip, TripStartError } from '@/services/trip_service';
import { pruneUnitIdentifications, saveUnitIdentification } from '@/services/unit_identification_repository';
import { useDeviceStore } from '@/store/device_store';

const sessionOf = (address: string): VgateStack => ({ address, connector: {}, handler: {} }) as unknown as VgateStack;
const chunk: SweepChunkRecord = {
  vehicleId: 'v', ecu: '7E0', start: 0, end: 255, doneUntil: 255, at: 1, hits: [],
  stats: { n: 1, positive: 0, nrcCounts: {}, noResponse: 0, errors: 0, durationMs: 1 }
};
const health = { verdict: 'green', sampleCount: 0, checks: [] } as unknown as HealthCheckResult;
const dtc = { dtcs: [], errors: [], freezeFrame: null } as unknown as DtcReport;

const writes: Array<[string, () => Promise<unknown>]> = [
  ['baseline points', () => saveBaselinePoints({ restVoltage: 12.6 })],
  ['health check event', () => saveHealthCheckEvent(health)],
  ['DTC read event', () => saveDtcReadEvent(dtc)],
  ['report event', () => saveReportEvent(['dtc'])],
  ['sensor reading', () => insertReading({ did: 'PID:0C', value: 1, unit: 'rpm', withinRange: true, range: [0, 1] })],
  ['discovery report', () => saveDiscoveryReport(DiscoveryReport.create('v', '7E0', []))],
  ['unit card', () => saveUnitIdentification('v', { ecuAddress: '7E0', readAt: 1 })],
  ['unit card pruning', () => pruneUnitIdentifications('v', [])],
  ['sweep chunk', () => saveSweepChunk(chunk)],
  ['pedal calibration', () => savePedalCalibrations('v', {})]
];

beforeEach(() => {
  mockSql.length = 0;
  useDeviceStore.setState({ activeSession: null, offlineDemo: false, otherCarHash: null });
});

describe.each([
  ['the demo', 'demo', { activeSession: sessionOf('DEMO') }],
  ['the simulator', 'demo', { activeSession: sessionOf('SIM:healthy') }],
  ['another car', 'other_car', { activeSession: sessionOf('02:00:00:00:00:01'), otherCarHash: 'abc' }]
] as const)('connected to %s', (_name, reason, state) => {
  beforeEach(() => useDeviceStore.setState(state));

  it.each(writes)('does not store: %s', async (_what, write) => {
    await write();
    expect(mockSql).toEqual([]);
  });

  it('does not start a trip, and says why', async () => {
    await expect(startTrip()).rejects.toBeInstanceOf(TripStartError);
    expect(mockSql).toEqual([]);
    expect(guestReason()).toBe(reason);
  });
});

it.each(writes)('stores with the own car connected: %s', async (_what, write) => {
  useDeviceStore.setState({ activeSession: sessionOf('02:00:00:00:00:01'), offlineDemo: true }); // stale demo flag: the session decides
  await write();
  expect(mockSql.some((s) => /^(INSERT|DELETE)/.test(s))).toBe(true);
});
