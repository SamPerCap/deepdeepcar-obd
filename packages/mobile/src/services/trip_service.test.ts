/** SPEC 0069 AC4 — retention at the production call-site (startTrip), start guards, discovery → signals. */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));

let mockStore: import('./trip_repository').TripStore;
jest.mock('./trip_repository', () => {
  const actual = jest.requireActual('./trip_repository');
  mockStore = actual.createMemoryTripStore();
  return { ...actual, sqliteTripStore: new Proxy({}, { get: (_t, k) => (mockStore as unknown as Record<string, unknown>)[k as string] }) };
});

jest.mock('@/store/device_store', () => {
  const { create } = jest.requireActual('zustand');
  const store = create(() => ({ activeSession: null as unknown, ecuSilent: false }));
  return { useDeviceStore: store };
});

const mockReports: unknown[] = [];
jest.mock('@/services/discovery_repository', () => ({ loadDiscoveryReports: jest.fn(async () => mockReports) }));
jest.mock('@/services/sensor_reader', () => ({
  addReadTap: jest.fn(() => () => undefined),
  readCodeByRef: jest.fn(async () => new Promise(() => undefined)), // never answers: the test stops the trip
  readCodesByRef: jest.fn(async () => new Promise(() => undefined)),
  currentPidPackSize: () => 6,
  linkTuningOf: () => null
}));
jest.mock('@/db/database', () => ({
  execAsync: jest.fn(async () => ({ rows: { _array: [] } })),
  initConnectionTables: jest.fn(async () => undefined)
}));

import BackgroundService from 'react-native-background-actions';
import { AppState } from 'react-native';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import { useDeviceStore } from '@/store/device_store';
import { MAX_TRIPS } from '@/lib/trip_retention';
import { TRIP_NEEDS_CONNECTION, TRIP_NEEDS_DISCOVERY, loadTripSignals, purgeTrips, startTrip, stopTrip } from './trip_service';
import type { TripMeta } from '@/lib/trip_format';

const META = (startedAt: number): TripMeta => ({
  startedAt,
  endedAt: startedAt + 1,
  endReason: 'user',
  appVersion: '0.1.0',
  signals: [],
  scheduler: { targetsMs: { fast: 500, medium: 7500, slow: 60000 }, periodsMs: { fast: 500, medium: 7500, slow: 60000 }, rps: null }
});

const supported = (kind: 'PID' | 'DID', id: string, ecuAddress = '7E0') =>
  DiscoveredCode.create({ kind, id, ecuAddress, status: 'SUPPORTED', payloadLength: 1, sampleBytes: [0] });

beforeEach(() => {
  mockReports.length = 0;
  useDeviceStore.setState({ activeSession: null });
});

describe('trip_service (SPEC 0069)', () => {
  it('loadTripSignals takes every unit from the persisted discovery', async () => {
    mockReports.push(
      DiscoveryReport.create('v', '7E0', [supported('PID', '0C'), supported('PID', '05'), supported('DID', 'F190')]),
      DiscoveryReport.create('v', '714', [supported('DID', '2203', '714')])
    );
    const signals = await loadTripSignals();
    expect(signals.map((s) => s.ref)).toEqual(['PID:0C', 'PID:05', 'DID:2203@714']);
    expect(signals[0].name).toBe('Engine RPM');
  });

  it('refuses to start without a connection or without a discovery (Spanish messages)', async () => {
    await expect(startTrip()).rejects.toThrow(TRIP_NEEDS_CONNECTION);
    useDeviceStore.setState({ activeSession: {} as never });
    await expect(startTrip()).rejects.toThrow(TRIP_NEEDS_DISCOVERY);
  });

  it('startTrip is the purge call-site: closes interrupted trips and keeps MAX_TRIPS; stop does not wait for a hung read', async () => {
    for (let i = 0; i < MAX_TRIPS + 2; i++) {
      const id = await mockStore.createTrip(META(1000 + i));
      if (i > 0) await mockStore.finishTrip(id, META(1000 + i)); // trip 1 was left open by a crash
    }
    mockReports.push(DiscoveryReport.create('v', '7E0', [supported('PID', '0C')]));
    useDeviceStore.setState({ activeSession: {} as never });
    const id = await startTrip();
    await stopTrip();
    const trips = await mockStore.listTrips();
    expect(trips.find((t) => t.id === 1)).toBeUndefined(); // oldest (and interrupted) purged
    expect(trips.find((t) => t.id === id)?.endReason).toBe('user');
    expect(trips.length).toBeLessThanOrEqual(MAX_TRIPS + 1);
  });

  it('a double tap starts one trip only', async () => {
    mockReports.push(DiscoveryReport.create('v', '7E0', [supported('PID', '0C')]));
    useDeviceStore.setState({ activeSession: {} as never });
    const before = new Set((await mockStore.listTrips()).map((t) => t.id));
    const results = await Promise.allSettled([startTrip(), startTrip()]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    await stopTrip();
    expect((await mockStore.listTrips()).filter((t) => !before.has(t.id))).toHaveLength(1); // startTrip may also purge old ones
  });

  it('SPEC 0078 AC4: a refused start never starts the foreground service', async () => {
    const service = BackgroundService as unknown as { start: jest.Mock };
    service.start.mockClear();
    await expect(startTrip()).rejects.toThrow(TRIP_NEEDS_CONNECTION);
    useDeviceStore.setState({ activeSession: {} as never });
    await expect(startTrip()).rejects.toThrow(TRIP_NEEDS_DISCOVERY);
    expect(service.start).not.toHaveBeenCalled();
  });

  it('SPEC 0078 AC4: startTrip starts the foreground service for the trip and stopTrip stops it', async () => {
    const service = BackgroundService as unknown as { start: jest.Mock; stop: jest.Mock; isRunning: jest.Mock };
    service.start.mockClear();
    service.stop.mockClear();
    let running = false;
    service.start.mockImplementation(async () => {
      running = true;
    });
    service.stop.mockImplementation(async () => {
      running = false;
    });
    service.isRunning.mockImplementation(() => running);
    try {
      mockReports.push(DiscoveryReport.create('v', '7E0', [supported('PID', '0C')]));
      useDeviceStore.setState({ activeSession: {} as never });
      await startTrip();
      expect(service.start).toHaveBeenCalledTimes(1);
      expect(running).toBe(true);
      await stopTrip();
      await new Promise((resolve) => setImmediate(resolve));
      expect(service.stop).toHaveBeenCalledTimes(1);
      expect(running).toBe(false);
    } finally {
      service.start.mockImplementation(async () => undefined);
      service.stop.mockImplementation(async () => undefined);
      service.isRunning.mockImplementation(() => false);
    }
  });

  it('SPEC 0078 AC5: the trip file records fgs_start and every app foreground/background transition', async () => {
    const listeners: ((s: string) => void)[] = [];
    const remove = jest.fn();
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(((_e: string, cb: (s: string) => void) => {
      listeners.push(cb);
      return { remove };
    }) as never);
    try {
      mockReports.push(DiscoveryReport.create('v', '7E0', [supported('PID', '0C')]));
      useDeviceStore.setState({ activeSession: {} as never });
      const id = await startTrip();
      expect(listeners).toHaveLength(1);
      listeners[0]('background');
      listeners[0]('active');
      await stopTrip();
      expect(remove).toHaveBeenCalledTimes(1);
      const trip = await mockStore.loadTrip(id);
      const events = trip!.chunks.flatMap((c) => c.e).map((e) => [e[1], e[3]]);
      expect(events).toEqual(
        expect.arrayContaining([
          ['fgs_start', null],
          ['app_state', { state: 'background' }],
          ['app_state', { state: 'active' }]
        ])
      );
    } finally {
      spy.mockRestore();
    }
  });

  it('purgeTrips never throws', async () => {
    const broken = { closeOpenTrips: async () => { throw new Error('db'); } } as unknown as typeof mockStore;
    await expect(purgeTrips(broken)).resolves.toEqual([]);
  });
});
