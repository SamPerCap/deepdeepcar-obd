const mockRunDiscovery = jest.fn();
jest.mock('@/services/discovery_runner', () => ({ runDiscovery: (...a: unknown[]) => mockRunDiscovery(...a) }));

import { startDiscovery } from './discovery_action';
import { resetDiscoveryStoreForTests, useDiscoveryStore } from '@/store/discovery_store';
import { humanizeError } from '@/lib/humanize_error';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';

const session = { connector: {}, handler: {} } as unknown as VgateStack;

describe('startDiscovery (SPEC 0075 RF3)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetDiscoveryStoreForTests();
  });

  it('mirrors running and progress, bumps the revision on success', async () => {
    let finish: () => void = () => {};
    mockRunDiscovery.mockImplementation((_s: VgateStack, onProgress: (p: unknown) => void) => {
      onProgress({ scanned: 3, total: 9, found: 1 });
      return new Promise<void>((r) => (finish = r));
    });
    const run = startDiscovery(session);
    expect(useDiscoveryStore.getState()).toMatchObject({ running: true, progress: { scanned: 3, total: 9, found: 1 }, error: null });
    finish();
    await run;
    expect(useDiscoveryStore.getState()).toMatchObject({ running: false, revision: 1, error: null });
    expect(mockRunDiscovery).toHaveBeenCalledWith(session, expect.any(Function));
  });

  it('ignores a second start while one is running', async () => {
    let finish: () => void = () => {};
    mockRunDiscovery.mockImplementation(() => new Promise<void>((r) => (finish = r)));
    const first = startDiscovery(session);
    await startDiscovery(session);
    expect(mockRunDiscovery).toHaveBeenCalledTimes(1);
    finish();
    await first;
  });

  it('humanizes the error, keeps the revision and clears running', async () => {
    mockRunDiscovery.mockRejectedValue(new Error('BLE desconectado'));
    await startDiscovery(session);
    expect(useDiscoveryStore.getState()).toMatchObject({ running: false, revision: 0, error: humanizeError(new Error('BLE desconectado')) });
  });

  it('a new run clears the previous error and progress', async () => {
    useDiscoveryStore.setState({ error: 'x', progress: { scanned: 1, total: 2, found: 0 } });
    mockRunDiscovery.mockImplementation(() => {
      expect(useDiscoveryStore.getState()).toMatchObject({ error: null, progress: null });
      return Promise.resolve();
    });
    await startDiscovery(session);
    expect(mockRunDiscovery).toHaveBeenCalled();
  });
});
