const mockPurgeOld = jest.fn(async () => undefined);
const mockFlushLogs = jest.fn(async () => undefined);
jest.mock('@/services/log_repository', () => ({
  purgeOld: () => mockPurgeOld(),
  flushLogs: () => mockFlushLogs()
}));
const mockHydrate = jest.fn(async () => undefined);
jest.mock('@/store/vehicle_profile_store', () => ({ useVehicleProfileStore: { getState: () => ({ hydrate: mockHydrate }) } }));
const listeners: ((s: string) => void)[] = [];
jest.mock('react-native', () => ({
  AppState: { addEventListener: (_e: string, cb: (s: string) => void) => { listeners.push(cb); return { remove: jest.fn() }; } }
}));

import { runStartupHousekeeping, resetStartupHousekeepingForTests } from './app_startup';

beforeEach(() => {
  mockPurgeOld.mockClear();
  mockFlushLogs.mockClear();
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
    listeners[0]('background');
    expect(mockFlushLogs).toHaveBeenCalledTimes(1);
  });
});

describe('App.tsx wiring (§36: production call-site)', () => {
  it('App.tsx calls runStartupHousekeeping at module level', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const src: string = require('fs').readFileSync(require('path').join(__dirname, '..', 'App.tsx'), 'utf8');
    expect(src).toMatch(/^runStartupHousekeeping\(\);/m);
  });
});
