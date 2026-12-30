/**
 * Trip of 2026-12-30: right after the app went to the background, reads of unit 714 timed out; from
 * then on every engine read got NO DATA for 28 s with the engine running, until a read of unit 710
 * made the connector set header and filter again. The ECU was never silent: the adapter was still
 * addressing the unit. Real reader + connector over the simulator, with replies lost or late.
 */
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn(),
  logDecision: jest.fn(),
  logZodError: jest.fn()
}));
jest.mock('@/services/log_repository', () => ({ insertLog: jest.fn(async () => undefined) }));

let mockActiveSession: unknown = null;
const mockSetEcuSilent = jest.fn();
jest.mock('@/store/device_store', () => ({
  useDeviceStore: { getState: () => ({ activeSession: mockActiveSession, setEcuSilent: mockSetEcuSilent }), setState: jest.fn() }
}));

import type { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import { Elm327DeviceConnector } from '@/infrastructure/ble/elm327_device_connector';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { MapDidCodec, defaultDidMap } from '@/infrastructure/did_codec';
import { SimulatedEcuPipe } from '@/infrastructure/simulation/simulated_ecu_pipe';
import { UDSHandler } from '@/infrastructure/uds_handler';
import { disposeEcuSessions } from '@/services/ecu_sessions';
import { ECU_SILENT_PROBE_MS, EcuSilentError, readCodesByRef, type BatchRead } from './sensor_reader';

/** One fault per matching command, in order. */
interface Fault {
  readonly on: RegExp;
  /**
   * `lost`: the adapter obeys but its reply never arrives. `late`: the reply of an earlier request
   * arrives instead, and the adapter, still busy, drops this command.
   */
  readonly kind: 'lost' | 'late';
  readonly reply?: string;
}

class FaultyPipe implements BleBytePipe {
  readonly faults: Fault[] = [];
  constructor(readonly sim: SimulatedEcuPipe) {}
  open = (address: string): Promise<void> => this.sim.open(address);
  close = (): Promise<void> => this.sim.close();
  isOpen = (): boolean => this.sim.isOpen();
  drain = (): Promise<void> => this.sim.drain();
  async writeAndRead(data: Buffer): Promise<Buffer> {
    const fault = this.faults[0];
    if (!fault?.on.test(data.toString('ascii').trim())) return this.sim.writeAndRead(data);
    this.faults.shift();
    if (fault.kind === 'late') return Buffer.from(`${fault.reply}\r\r>`, 'ascii');
    await this.sim.writeAndRead(data);
    throw new TimeoutError(3000, 'BLE writeAndRead');
  }
}

const ENGINE = ['PID:0C', 'PID:0D'];
const UNIT = 'DID:2203@714';
let now = 1_000_000;
let stack: VgateStack;
let pipe: FaultyPipe;

const answered = (r: BatchRead): boolean[] => r.items.map((i) => 'value' in i);

beforeEach(async () => {
  now = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  mockSetEcuSilent.mockReset();
  pipe = new FaultyPipe(new SimulatedEcuPipe('vag_gateway', { now: () => now, latencyMs: 0 }));
  const connector = new Elm327DeviceConnector(pipe);
  await connector.connect('SIM:vag_gateway');
  stack = { connector, handler: new UDSHandler(connector, new MapDidCodec(defaultDidMap())) };
  mockActiveSession = stack;
  expect(answered(await readCodesByRef([...ENGINE, UNIT]))).toEqual([true, true, true]);
});
afterEach(() => {
  disposeEcuSessions(stack);
  mockActiveSession = null;
  jest.restoreAllMocks();
});

describe('engine reads after a unit read timed out', () => {
  it('the late unit answer taken for the OK of a filter change does not silence the engine', async () => {
    pipe.faults.push({ on: /^222203/, kind: 'lost' }, { on: /^222203/, kind: 'lost' }, { on: /^ATCRA$/, kind: 'late', reply: '77E0462220300AAAAAA' });
    const [unit] = (await readCodesByRef([UNIT])).items;
    expect(unit).toMatchObject({ error: expect.any(TimeoutError) });

    expect(answered(await readCodesByRef(ENGINE))).toEqual([true, true]);
    expect(pipe.faults).toEqual([]);
    expect(mockSetEcuSilent).not.toHaveBeenCalledWith(true);
  });

  it('a NO DATA that belongs to the unit is not read as the engine going silent', async () => {
    pipe.faults.push({ on: /^222203/, kind: 'lost' }, { on: /^222203/, kind: 'lost' }, { on: /^ATCRA$/, kind: 'late', reply: 'NO DATA' });
    await readCodesByRef([UNIT]);
    expect(answered(await readCodesByRef(ENGINE))).toEqual([true, true]);
    expect(mockSetEcuSilent).not.toHaveBeenCalledWith(true);
  });

  it('a header change whose OK was lost does not leave the engine reads addressed to the unit', async () => {
    await readCodesByRef(ENGINE); // back on the engine header
    pipe.faults.push({ on: /^ATSH714$/, kind: 'lost' });
    expect(answered(await readCodesByRef([UNIT]))).toEqual([false]);
    expect(answered(await readCodesByRef(ENGINE))).toEqual([true, true]);
    expect(mockSetEcuSilent).not.toHaveBeenCalledWith(true);
  });

  it('a late answer without any timeout is noticed too: the filter command is repeated until it is acknowledged', async () => {
    pipe.faults.push({ on: /^ATCRA$/, kind: 'late', reply: '77E0462220300AAAAAA' });
    expect(answered(await readCodesByRef(ENGINE))).toEqual([true, true]);
  });
});

describe('ECU silent', () => {
  it('an adapter that lost its addressing unnoticed recovers on the first probe', async () => {
    await readCodesByRef(ENGINE);
    await pipe.sim.writeAndRead(Buffer.from('ATCRA77E\r', 'ascii')); // behind the connector's back
    expect((await readCodesByRef(ENGINE)).items[0]).toMatchObject({ error: expect.any(EcuSilentError) });
    now += ECU_SILENT_PROBE_MS;
    expect(answered(await readCodesByRef(ENGINE))[0]).toBe(true); // one read is the probe
    expect(answered(await readCodesByRef(ENGINE))).toEqual([true, true]);
    expect(mockSetEcuSilent).toHaveBeenLastCalledWith(false);
  });
});
