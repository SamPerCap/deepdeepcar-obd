/**
 * SPEC 0026 (§3.2) — connection_session.ts. establishSession() sequences
 * createVgateStack (or an injected factory) -> connector.connect(address) ->
 * (WITHOUT 10 03 since audit C1), returning the live stack. Factored out so
 * useConnection and DevicesScreen don't duplicate the connect+openSession
 * sequence (SRP/DRY, per contract).
 *
 * SPEC 0029 (contract §3.3/§0) — establishSession is now instrumented with
 * logInfo/logError. `@/lib/logger` is mocked (never the real SQLite-backed
 * logger — see contract §0 for why an unmocked expo-sqlite path is unsafe in
 * this test file) so CA4 can assert the logger is called with the right
 * tag/level without touching persistence.
 */
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';

const mockConnect = jest.fn();
const mockDisconnect = jest.fn();
const mockOpenSession = jest.fn();
const mockSetKeepAliveRunner = jest.fn();
const mockCreateVgateStack = jest.fn();

jest.mock('@/infrastructure/ble/vgate_stack', () => ({
  createVgateStack: (...args: unknown[]) => mockCreateVgateStack(...args)
}));

const mockSelectPipeFactory = jest.fn();
jest.mock('@/services/session_pipe_selector', () => ({
  selectPipeFactory: (...args: unknown[]) => mockSelectPipeFactory(...args)
}));

const mockEnqueue = jest.fn();
jest.mock('@/services/sensor_reader', () => ({ enqueueTransportOp: (...a: unknown[]) => mockEnqueue(...a) }));

jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn()
}));

import { establishSession } from './connection_session';
import { logInfo, logError } from '@/lib/logger';
import { stopConnectionSupervisor } from './connection_supervisor';

function fakeStack(): VgateStack {
  return {
    connector: { connect: mockConnect, disconnect: mockDisconnect } as unknown as VgateStack['connector'],
    handler: {
      openSession: mockOpenSession,
      setKeepAliveRunner: mockSetKeepAliveRunner,
      readDataByIdentifier: jest.fn()
    } as unknown as VgateStack['handler']
  };
}

describe('establishSession', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockConnect.mockResolvedValue(undefined);
    mockDisconnect.mockResolvedValue(undefined);
    mockOpenSession.mockResolvedValue(undefined);
  });
  afterAll(() => stopConnectionSupervisor());

  it('audit C1: connects (ELM327 init) and does NOT open the extended UDS session', async () => {
    const factory = jest.fn(() => fakeStack());

    const session = await establishSession('AA:BB:CC:DD:EE:FF', factory);

    expect(factory).toHaveBeenCalledTimes(1);
    expect(mockConnect).toHaveBeenCalledWith('AA:BB:CC:DD:EE:FF');
    expect(mockOpenSession).not.toHaveBeenCalled();
    expect(session.address).toBe('AA:BB:CC:DD:EE:FF');
  });

  it('audit C1: TesterPresent of the handler goes through the transport mutex', async () => {
    await establishSession('AA:BB:CC:DD:EE:FF', () => fakeStack());
    expect(mockSetKeepAliveRunner).toHaveBeenCalledTimes(1);
    const runner = mockSetKeepAliveRunner.mock.calls[0][0] as (op: () => Promise<void>) => Promise<void>;
    const op = jest.fn();
    void runner(op);
    expect(mockEnqueue).toHaveBeenCalledWith(op, 'alert'); // P1-4: prioridad alta
  });

  it('defaults to createVgateStack with the pipe chosen by selectPipeFactory (SPEC 0044 CA7 call-site) when no factory is given', async () => {
    mockCreateVgateStack.mockReturnValue(fakeStack());
    const pipeFactory = jest.fn();
    mockSelectPipeFactory.mockResolvedValue(pipeFactory);

    await establishSession('AA:BB:CC:DD:EE:FF');

    expect(mockSelectPipeFactory).toHaveBeenCalledWith('AA:BB:CC:DD:EE:FF');
    expect(mockCreateVgateStack).toHaveBeenCalledTimes(1);
    expect(mockCreateVgateStack).toHaveBeenCalledWith(undefined, pipeFactory);
    expect(mockConnect).toHaveBeenCalledWith('AA:BB:CC:DD:EE:FF');
  });

  it('propagates a connect() failure and releases the transport (no leaked BLE handle)', async () => {
    mockConnect.mockRejectedValue(new Error('link failed'));

    await expect(establishSession('AA:BB:CC:DD:EE:FF', () => fakeStack())).rejects.toThrow('link failed');
    expect(mockDisconnect).toHaveBeenCalledTimes(1);
    expect(mockOpenSession).not.toHaveBeenCalled();
  });

  it('still propagates the original connect() error even if the cleanup disconnect() itself fails', async () => {
    mockConnect.mockRejectedValue(new Error('link failed'));
    mockDisconnect.mockRejectedValue(new Error('already gone'));

    await expect(establishSession('AA:BB:CC:DD:EE:FF', () => fakeStack())).rejects.toThrow('link failed');
  });

  describe('CA4: structured logging (SPEC 0029)', () => {
    it('logs 2x logInfo with tag "connection_session" on a successful establish', async () => {
      await establishSession('AA:BB:CC:DD:EE:FF', () => fakeStack());

      expect(logInfo).toHaveBeenCalledTimes(2);
      expect(logInfo).toHaveBeenCalledWith('connection_session', expect.any(String), expect.any(Object));
      expect(logError).not.toHaveBeenCalled();
    });

    it('logs logError with tag "connection_session" when connect() fails', async () => {
      mockConnect.mockRejectedValue(new Error('link failed'));

      await expect(establishSession('AA:BB:CC:DD:EE:FF', () => fakeStack())).rejects.toThrow('link failed');

      expect(logError).toHaveBeenCalledWith('connection_session', expect.stringContaining('failed'), expect.any(Object));
    });
  });
});
