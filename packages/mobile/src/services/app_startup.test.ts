const mockPurgeOld = jest.fn(async () => undefined);
const mockFlushLogs = jest.fn(async () => undefined);
const mockFlushTrace = jest.fn(async () => undefined);
jest.mock('@/services/session_recording_repository', () => ({ flushActiveTraceSink: () => mockFlushTrace() }));
jest.mock('@/services/log_repository', () => ({
  purgeOld: () => mockPurgeOld(),
  flushLogs: () => mockFlushLogs()
}));
const mockHydrate = jest.fn(async () => undefined);
jest.mock('@/store/vehicle_profile_store', () => ({ useVehicleProfileStore: { getState: () => ({ hydrate: mockHydrate }) } }));
const mockLogInfo = jest.fn();
jest.mock('@/lib/logger', () => ({ logInfo: (...a: unknown[]) => mockLogInfo(...a), logWarn: jest.fn(), logError: jest.fn(), logDebug: jest.fn() }));
const listeners: ((s: string) => void)[] = [];
jest.mock('react-native', () => ({
  AppState: { currentState: 'active', addEventListener: (_e: string, cb: (s: string) => void) => { listeners.push(cb); return { remove: jest.fn() }; } }
}));

import { runStartupHousekeeping, resetStartupHousekeepingForTests } from './app_startup';

beforeEach(() => {
  mockPurgeOld.mockClear();
  mockFlushLogs.mockClear();
  mockFlushTrace.mockClear();
  mockLogInfo.mockClear();
  listeners.length = 0;
  resetStartupHousekeepingForTests();
});

describe('runStartupHousekeeping (R2)', () => {
  it('purges logs once at startup', () => {
    runStartupHousekeeping();
    expect(mockPurgeOld).toHaveBeenCalledTimes(1);
  });

  it('is idempotent: a second call neither purges again nor adds listeners', () => {
    runStartupHousekeeping();
    runStartupHousekeeping();
    expect(mockPurgeOld).toHaveBeenCalledTimes(1);
    expect(listeners).toHaveLength(1);
  });

  it('flushes the log queue when the app leaves the foreground, not when it returns', () => {
    runStartupHousekeeping();
    listeners[0]('active');
    expect(mockFlushLogs).not.toHaveBeenCalled();
    expect(mockFlushTrace).not.toHaveBeenCalled();
    listeners[0]('background');
    expect(mockFlushLogs).toHaveBeenCalledTimes(1);
    expect(mockFlushTrace).toHaveBeenCalledTimes(1); // SPEC 0080 RF5
  });
});

describe('app_state log (SPEC 0078 RF5)', () => {
  it('logs one row per transition with from/to and keeps the flush on leaving', () => {
    runStartupHousekeeping();
    listeners[0]('background');
    listeners[0]('background'); // repeated state: no new row
    listeners[0]('active');
    const rows = mockLogInfo.mock.calls.filter((c) => c[0] === 'app_state').map((c) => c[2]);
    expect(rows).toEqual([
      { from: 'active', to: 'background' },
      { from: 'background', to: 'active' }
    ]);
    expect(mockFlushLogs).toHaveBeenCalledTimes(2);
  });
});

describe('App.tsx wiring (§36: production call-site)', () => {
  it('App.tsx calls runStartupHousekeeping at module level', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const src: string = require('fs').readFileSync(require('path').join(__dirname, '..', 'App.tsx'), 'utf8');
    expect(src).toMatch(/^runStartupHousekeeping\(\);/m);
  });
});
