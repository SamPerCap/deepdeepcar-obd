jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));
const mockEstablish = jest.fn();
jest.mock('@/services/connection_session', () => ({
  establishSession: (...a: unknown[]) => mockEstablish(...a)
}));

const mockStoredHash: { value: string | null } = { value: null };
jest.mock('@/services/own_vehicle_repository', () => ({
  loadOwnVehicleHash: jest.fn(async () => mockStoredHash.value),
  saveOwnVehicleHash: jest.fn(async (hash: string) => {
    mockStoredHash.value = hash;
  })
}));

const mockStopTrip = jest.fn(async () => undefined);
jest.mock('@/services/trip_service', () => ({ stopTrip: () => mockStopTrip() }));

import { connectWithStages, disconnectCurrent } from './connection_flow';
import { adoptCurrentVehicle } from '@/services/own_vehicle';
import { useDeviceStore } from '@/store/device_store';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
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

  it('closes the previous session before opening the new one, so a failed attempt leaves no link behind', async () => {
    const previous = fakeStack(() => []);
    useDeviceStore.setState({ activeSession: previous as unknown as VgateStack, connectionStatus: 'connected' });
    mockEstablish.mockImplementation(async () => {
      expect(previous.connector.disconnect).toHaveBeenCalledTimes(1);
      expect(useDeviceStore.getState().activeSession).toBeNull();
      throw new Error('out of range');
    });
    await expect(connectWithStages('BB', () => undefined)).rejects.toThrow('out of range');
    expect(mockEstablish).toHaveBeenCalledTimes(1);
  });

  it('disconnectCurrent closes the session and leaves the state disconnected', async () => {
    const live = fakeStack(() => []);
    useDeviceStore.setState({ activeSession: live as unknown as VgateStack, connectionStatus: 'connected', connectedDeviceName: 'Vgate' });
    await disconnectCurrent();
    expect(live.connector.disconnect).toHaveBeenCalledTimes(1);
    expect(useDeviceStore.getState()).toMatchObject({ activeSession: null, connectionStatus: 'disconnected', connectedDeviceName: null });
  });

  describe('which car is it (VIN)', () => {
    const MINE = 'WVWZZZ1KZAW000001';
    const OTHER = 'WVWZZZ1KZAW000002';
    const connectTo = async (vin: string | null, address = 'AA'): Promise<void> => {
      const stack = fakeStack((h) => (h === '0100' ? [{ ecu: '7E8', data: Buffer.from('410018000000', 'hex') }] : []));
      const sendAll = jest.fn(async () => (vin ? [Buffer.concat([Buffer.from([0x49, 0x02, 0x01]), Buffer.from(vin, 'latin1')])] : []));
      mockEstablish.mockResolvedValue({ ...stack, connector: { ...stack.connector, sendAll } });
      await connectWithStages(address, () => undefined);
    };
    beforeEach(() => {
      mockStoredHash.value = null;
      useDeviceStore.setState({ activeSession: null, otherCarHash: null });
    });

    it('the first car read becomes the own one; another VIN is flagged until the user adopts it', async () => {
      await connectTo(MINE);
      expect(useDeviceStore.getState().otherCarHash).toBeNull();
      expect(mockStoredHash.value).not.toBeNull();
      expect(mockStoredHash.value).not.toContain('000001'); // the VIN itself is not stored

      await connectTo(OTHER);
      expect(useDeviceStore.getState().otherCarHash).not.toBeNull();
      await connectTo(MINE);
      expect(useDeviceStore.getState().otherCarHash).toBeNull();

      await connectTo(OTHER);
      await adoptCurrentVehicle();
      expect(useDeviceStore.getState().otherCarHash).toBeNull();
      await connectTo(MINE);
      expect(useDeviceStore.getState().otherCarHash).not.toBeNull();
    });

    it('a trip waiting for its adapter stops when what connects is not the own car', async () => {
      await connectTo(MINE);
      mockStopTrip.mockClear();
      await connectTo(MINE);
      expect(mockStopTrip).not.toHaveBeenCalled();
      await connectTo(OTHER);
      expect(mockStopTrip).toHaveBeenCalledTimes(1);
      await connectTo(MINE, 'DEMO');
      expect(mockStopTrip).toHaveBeenCalledTimes(2);
    });

    it('a car that gives no VIN is taken as the own one, and the demo never becomes it', async () => {
      await connectTo(null);
      await connectTo(OTHER, 'DEMO');
      await connectTo(OTHER, 'SIM:healthy');
      expect(mockStoredHash.value).toBeNull();
      expect(useDeviceStore.getState().otherCarHash).toBeNull();
    });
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
