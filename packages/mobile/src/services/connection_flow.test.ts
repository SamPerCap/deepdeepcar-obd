jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));
const mockEstablish = jest.fn();
jest.mock('@/services/connection_session', () => ({
  establishSession: (...a: unknown[]) => mockEstablish(...a)
}));

import { connectWithStages } from './connection_flow';
import type { ConnectionProgress } from '@/lib/connection_stages';
import { useCopilotStore } from '@/store/copilot_store';

function fakeStack(reply: (hex: string) => { ecu: string | null; data: Buffer }[]) {
  return {
    connector: {
      sendAllEcu: jest.fn(async (b: Buffer) => reply(b.toString('hex'))),
      send: jest.fn(async (b: Buffer) => reply(b.toString('hex'))[0].data),
      disconnect: jest.fn(async () => undefined)
    },
    handler: {}
  };
}

describe('connectWithStages (UI paso 5a)', () => {
  beforeEach(() => mockEstablish.mockReset());

  it('goes through the eight stages in order and ends with reading available', async () => {
    const stack = fakeStack((h) => (h === '0100' ? [{ ecu: '7E8', data: Buffer.from('410018000000', 'hex') }] : []));
    mockEstablish.mockImplementation(async (_a: string, _f: unknown, onStage: (s: string) => void) => {
      onStage('adapter_found');
      onStage('connecting');
      onStage('adapter_connected');
      return stack;
    });
    const seen: ConnectionProgress[] = [];
    const s = await connectWithStages('AA', (p) => seen.push(p));
    expect(s).toBe(stack);
    expect(seen.map((p) => p.stage)).toEqual([
      'searching', 'adapter_found', 'connecting', 'adapter_connected', 'ecu_detected', 'protocol', 'discovering', 'ready'
    ]);
    expect(seen.every((p) => p.failure === null)).toBe(true);
    expect(seen.find((p) => p.stage === 'protocol')?.detail).toBe('CAN 11 bit');
    expect(seen[seen.length - 1].detail).toMatch(/datos estándar/);
  });

  it('if the ECU does not respond: failure at «ECU detectada», releases the adapter and rethrows', async () => {
    const stack = fakeStack(() => []);
    mockEstablish.mockImplementation(async (_a: string, _f: unknown, onStage: (s: string) => void) => {
      onStage('adapter_connected');
      return stack;
    });
    const seen: ConnectionProgress[] = [];
    await expect(connectWithStages('AA', (p) => seen.push(p))).rejects.toThrow(/NO DATA/);
    const last = seen[seen.length - 1];
    expect(last.stage).toBe('ecu_detected');
    expect(last.failure).toBeInstanceOf(Error);
    expect(stack.connector.disconnect).toHaveBeenCalled();
  });

  it('if the connection to the adapter fails: the failure stays at the stage reached', async () => {
    mockEstablish.mockImplementation(async (_a: string, _f: unknown, onStage: (s: string) => void) => {
      onStage('adapter_found');
      onStage('connecting');
      throw new Error('UNABLE TO CONNECT');
    });
    const seen: ConnectionProgress[] = [];
    await expect(connectWithStages('AA', (p) => seen.push(p))).rejects.toThrow();
    expect(seen[seen.length - 1]).toMatchObject({ stage: 'connecting' });
    expect(seen[seen.length - 1].failure).toBeInstanceOf(Error);
  });

  it('SPEC 0060: starting a connection turns co-pilot mode off, even if it then fails', async () => {
    useCopilotStore.setState({ enabled: true });
    mockEstablish.mockImplementation(async () => {
      throw new Error('boom');
    });
    await expect(connectWithStages('AA', () => undefined)).rejects.toThrow('boom');
    expect(useCopilotStore.getState().enabled).toBe(false);
  });
});
