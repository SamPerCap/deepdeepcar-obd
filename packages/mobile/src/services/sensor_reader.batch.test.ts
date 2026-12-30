/** SPEC 0070 RF4/AC3 — batch reads: multi-PID / multi-DID packing, probe, fallbacks, flags, taps. */
const mockLogDecision = jest.fn();
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn(),
  logDecision: (...a: unknown[]) => mockLogDecision(...a),
  logZodError: jest.fn()
}));
jest.mock('@/services/log_repository', () => ({ insertLog: jest.fn(async () => undefined) }));

let mockActiveSession: unknown = null;
jest.mock('@/store/device_store', () => ({
  useDeviceStore: { getState: () => ({ activeSession: mockActiveSession, setEcuSilent: jest.fn() }), setState: jest.fn() }
}));

import { Elm327DeviceConnector } from '@/infrastructure/ble/elm327_device_connector';
import { UDSHandler } from '@/infrastructure/uds_handler';
import { MapDidCodec, defaultDidMap } from '@/infrastructure/did_codec';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { SimulatedEcuPipe, type SimulatedEcuOptions } from '@/infrastructure/simulation/simulated_ecu_pipe';
import { disposeEcuSessions } from '@/services/ecu_sessions';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';
import { BatchStoppedError, CodeNotSupportedError, EcuSilentError, addReadTap, currentPidPackSize, engineObdRequester, linkTuningOf, readCodesByRef, type BatchRead } from './sensor_reader';

const FAST = ['PID:0C', 'PID:0D', 'PID:05', 'PID:11', 'PID:0B', 'PID:04'];
const ENGINE_DIDS = ['DID:24FC', 'DID:11BD', 'DID:14CB'];

let stacks: VgateStack[] = [];

async function connect(options: SimulatedEcuOptions = {}, scenario: 'healthy' | 'multi_ecu' | 'vag_gateway' = 'healthy') {
  const pipe = new SimulatedEcuPipe(scenario, { now: () => 1_000_000, latencyMs: 0, ...options });
  const connector = new Elm327DeviceConnector(pipe);
  await connector.connect('SIM:' + scenario);
  const stack: VgateStack = { connector, handler: new UDSHandler(connector, new MapDidCodec(defaultDidMap())) };
  stacks.push(stack);
  mockActiveSession = stack;
  return { pipe, stack };
}

const values = (r: BatchRead): Array<number | null> => r.items.map((i) => ('value' in i ? i.value.value : null));

/** Oracle (§14): frames of `41` + (pid + data) per PID, from the simulator's own single answers. */
const frames = (len: number): number => (len <= 7 ? 1 : 1 + Math.ceil((len - 6) / 7));

beforeEach(() => mockLogDecision.mockReset());
afterEach(() => {
  stacks.forEach(disposeEcuSessions);
  stacks = [];
  mockActiveSession = null;
});

describe('readCodesByRef — multi-PID', () => {
  it('reads singly while lengths are unknown, then packs 6 PIDs into one hinted physical request with the same values', async () => {
    const { pipe } = await connect();
    const first = await readCodesByRef(FAST);
    expect(first.requests).toBe(FAST.length); // the probe's 3 requests are its own, not the batch's
    expect(linkTuningOf()).toEqual({ physicalObd: true, countHint: true, multiPid: true, multiDid: null });
    expect(currentPidPackSize()).toBe(6);

    const mark = pipe.requests.length;
    const second = await readCodesByRef(FAST);
    expect(second.requests).toBe(1);
    // reply length from the single answers: 0C has 2 data bytes, the other five 1 → 1 + 6 + 7 bytes.
    expect(pipe.requests.slice(mark)).toEqual([`010C0D05110B04${frames(1 + 6 + 7).toString(16).toUpperCase()}`]);
    expect(values(second)).toEqual(values(first));
    expect(second.items.map((i) => i.ref)).toEqual(FAST);
  });

  it('every packed item reaches the read taps (trip logger, readings windows)', async () => {
    await connect();
    await readCodesByRef(FAST);
    const seen: string[] = [];
    const remove = addReadTap((key, o) => {
      if (o.ok) seen.push(key);
    });
    await readCodesByRef(FAST);
    remove();
    expect(seen).toEqual(FAST);
  });

  it('more than 6 PIDs: packed in requests of 6 in input order', async () => {
    const { pipe } = await connect();
    const refs = [...FAST, 'PID:0F', 'PID:2F'];
    await readCodesByRef(refs);
    const mark = pipe.requests.length;
    const r = await readCodesByRef(refs);
    expect(r.requests).toBe(2);
    expect(pipe.requests.slice(mark).map((c) => c.slice(0, -1))).toEqual(['010C0D05110B04', '010F2F']);
  });

  it('legacy clone: hint and multi-PID off, every PID read singly on 7E0 (no header switch)', async () => {
    const { pipe } = await connect({ legacyClone: true });
    await readCodesByRef(FAST);
    expect(linkTuningOf()).toMatchObject({ physicalObd: true, countHint: false, multiPid: false });
    const mark = pipe.requests.length;
    const r = await readCodesByRef(FAST);
    expect(r.requests).toBe(6);
    expect(pipe.requests.slice(mark)).toEqual(FAST.map((ref) => '01' + ref.slice(4)));
    expect(currentPidPackSize()).toBe(1);
  });

  it('an unsupported PID fails once, is flagged, and is never packed or sent again', async () => {
    const { pipe } = await connect();
    const refs = ['PID:0C', 'PID:5E', 'PID:0D'];
    const first = await readCodesByRef(refs);
    expect('error' in first.items[1]).toBe(true);
    const mark = pipe.requests.length;
    const second = await readCodesByRef(refs);
    expect(second.items[1]).toMatchObject({ error: expect.any(CodeNotSupportedError) });
    expect(pipe.requests.slice(mark).map((c) => c.slice(0, -1))).toEqual(['010C0D']);
  });

  it('a ref listed twice is read once and both items carry the value (packing stays on)', async () => {
    const { pipe } = await connect();
    const refs = ['PID:0C', 'PID:0D', 'PID:0C'];
    await readCodesByRef(refs);
    const mark = pipe.requests.length;
    const r = await readCodesByRef(refs);
    expect(r.requests).toBe(1);
    expect(pipe.requests.slice(mark).map((c) => c.slice(0, -1))).toEqual(['010C0D']);
    expect(values(r)[0]).toBe(values(r)[2]);
    expect(r.items.map((i) => i.ref)).toEqual(refs);
    expect(linkTuningOf()?.multiPid).toBe(true);
  });

  it('shouldStop ends the batch between requests; the rest are BatchStoppedError items', async () => {
    const { pipe } = await connect({ legacyClone: true });
    await readCodesByRef(FAST);
    const mark = pipe.requests.length;
    let reads = 0;
    const r = await readCodesByRef(FAST, { shouldStop: () => reads++ >= 2 });
    expect(pipe.requests.length - mark).toBe(2);
    expect(r.items.slice(2).every((i) => 'error' in i && i.error instanceof BatchStoppedError)).toBe(true);
  });

  it('a single ref: no probe, read as before', async () => {
    const { pipe } = await connect();
    const mark = pipe.requests.length;
    const r = await readCodesByRef(['PID:0C']);
    expect(r.requests).toBe(1);
    expect(pipe.requests.slice(mark)).toEqual(['ATSH7DF', '010C']);
    expect(linkTuningOf()).toBeNull();
  });
});

describe('readCodesByRef — multi-DID (probed by its first packed request)', () => {
  it('packs engine DIDs that answered singly; the first packed answer turns multi-DID on', async () => {
    const { pipe } = await connect({}, 'multi_ecu');
    const first = await readCodesByRef(ENGINE_DIDS);
    expect(first.items.every((i) => 'value' in i)).toBe(true);
    const mark = pipe.requests.length;
    const second = await readCodesByRef(ENGINE_DIDS);
    expect(second.requests).toBe(1);
    // 62 + (2 + 2) + (2 + 2) + (2 + 1) = 12 bytes → 2 frames
    expect(pipe.requests.slice(mark)).toEqual([`2224FC11BD14CB${frames(12)}`]);
    expect(values(second)).toEqual(values(first));
    expect(linkTuningOf()?.multiDid).toBe(true);
  });

  it('an ECU that rejects several DIDs (7F 22 13): multi-DID off for the connection, the batch finished singly', async () => {
    const { pipe } = await connect({ legacyClone: true }, 'multi_ecu');
    const first = await readCodesByRef(ENGINE_DIDS);
    const second = await readCodesByRef(ENGINE_DIDS);
    expect(values(second)).toEqual(values(first));
    expect(linkTuningOf()?.multiDid).toBe(false);
    expect(mockLogDecision).toHaveBeenCalledWith('link_tuning', expect.objectContaining({ rule: 'multi_did', result: 'off' }));
    const mark = pipe.requests.length;
    const third = await readCodesByRef(ENGINE_DIDS);
    expect(third.requests).toBe(3);
    expect(pipe.requests.slice(mark)).toEqual(['2224FC', '2211BD', '2214CB']);
  });
});

describe('readCodesByRef — untrusted packed replies (stub connector)', () => {
  /** A connector double: the probe gets a full adapter; packed requests get `packed`. */
  function stubSession(packed: (data: Buffer) => Buffer) {
    const bitmap = [0x41, 0x00, 0x18, 0x18, 0x00, 0x00]; // 04, 05, 0C, 0D advertised
    const singles: Record<string, number[]> = { '010c': [0x41, 0x0c, 0x1a, 0xf8], '010d': [0x41, 0x0d, 0x32], '0105': [0x41, 0x05, 0x7b] };
    const sent: string[] = [];
    const connector = {
      sendAllEcu: jest.fn(async (data: Buffer) => {
        const hex = data.toString('hex');
        if (hex === '0100') return [{ ecu: '7E8', data: Buffer.from(bitmap) }];
        return [{ ecu: '7E8', data: Buffer.from([0x41, 0x0c, 0x1a, 0xf8, 0x0d, 0x32]) }];
      }),
      send: jest.fn(async (data: Buffer) => {
        const hex = data.toString('hex');
        sent.push(hex);
        if (data.length > 2) return packed(data);
        return Buffer.from(singles[hex]);
      }),
      invalidateAdapterState: jest.fn()
    };
    const stack = { connector, handler: {} } as unknown as VgateStack;
    mockActiveSession = stack;
    return { sent };
  }
  const REFS = ['PID:0C', 'PID:0D', 'PID:05'];

  it('SPEC 0084: a malformed reply is read singly but does not turn multi-PID off', async () => {
    const { sent } = stubSession(() => Buffer.from([0x41, 0x0c, 0x1a]));
    await readCodesByRef(REFS);
    sent.length = 0;
    const r = await readCodesByRef(REFS);
    expect(r.items.every((i) => 'value' in i)).toBe(true);
    expect(sent).toEqual(['010c0d05', '010c', '010d', '0105']);
    expect(linkTuningOf()?.multiPid).toBe(true);
  });

  /** Replies to a packed request with every asked PID, except that `bad` garbles the whole reply. */
  const garbledBy = (bad: string) => (data: Buffer): Buffer => {
    const one: Record<string, number[]> = { '0c': [0x0c, 0x1a, 0xf8], '0d': [0x0d, 0x32], '05': [0x05, 0x7b] };
    const pids = (data.toString('hex').match(/../g) as string[]).slice(1);
    if (pids.includes(bad)) return Buffer.from([0x41, 0x0c, 0x1a]);
    return Buffer.from([0x41, ...pids.flatMap((p) => one[p])]);
  };

  it('SPEC 0084: a code that garbles its group ends up alone and the others stay packed', async () => {
    const { sent } = stubSession(garbledBy('05'));
    for (let n = 0; n < 8; n++) {
      const r = await readCodesByRef(REFS);
      expect(r.items.map((i) => ('value' in i ? i.value.value : null))).toEqual([1726, 50, 83]);
    }
    sent.length = 0;
    await readCodesByRef(REFS);
    expect(sent).toEqual(['010c0d', '0105']);
    expect(linkTuningOf()?.multiPid).toBe(true);
  });

  it('SPEC 0084: one garbled reply among good ones changes nothing', async () => {
    let n = 0;
    const good = garbledBy('none');
    const { sent } = stubSession((data) => (++n % 2 === 1 ? Buffer.from([0x41, 0x0c, 0x1a]) : good(data)));
    for (let i = 0; i < 11; i++) await readCodesByRef(REFS);
    sent.length = 0;
    await readCodesByRef(REFS);
    expect(sent[0]).toBe('010c0d05');
  });

  it('SPEC 0084: once packing has worked, a pair that lost its second code only sets that code apart', async () => {
    const good = garbledBy('none');
    let drop = false;
    const { sent } = stubSession((data) => (drop ? Buffer.from([0x41, 0x0c, 0x1a, 0xf8]) : good(data)));
    await readCodesByRef(REFS);
    await readCodesByRef(REFS); // packed and whole
    drop = true;
    const r = await readCodesByRef(['PID:0C', 'PID:0D']);
    expect(r.items.map((i) => ('value' in i ? i.value.value : null))).toEqual([1726, 50]);
    await readCodesByRef(['PID:0C', 'PID:0D']);
    expect(linkTuningOf()?.multiPid).toBe(true);
    drop = false;
    sent.length = 0;
    await readCodesByRef(REFS);
    expect(sent).toEqual(['010c05', '010d']);
  });

  it('SPEC 0084: a link where no packed reply is ever whole ends without packing', async () => {
    const { sent } = stubSession(() => Buffer.from([0x41, 0x0c, 0x1a]));
    for (let i = 0; i < 12; i++) await readCodesByRef(REFS);
    sent.length = 0;
    await readCodesByRef(REFS);
    expect(sent).toEqual(['010c', '010d', '0105']);
  });

  it('only the first PID answered: multi-PID off, the first value kept, the rest read singly', async () => {
    const { sent } = stubSession(() => Buffer.from([0x41, 0x0c, 0x1a, 0xf8]));
    await readCodesByRef(REFS);
    sent.length = 0;
    const r = await readCodesByRef(REFS);
    expect(r.items.map((i) => ('value' in i ? i.value.value : null))).toEqual([1726, 50, 83]);
    expect(sent).toEqual(['010c0d05', '010d', '0105']);
    expect(linkTuningOf()?.multiPid).toBe(false);
  });

  it('ignition off during a packed read: the first fallback read flags the ECU silent, the rest never reach the bus', async () => {
    let off = false;
    const { sent } = stubSession(() => {
      off = true;
      throw new Elm327Error('ELM327: NO DATA');
    });
    const stack = mockActiveSession as { connector: { send: jest.Mock } };
    const send = stack.connector.send.getMockImplementation() as (d: Buffer) => Promise<Buffer>;
    stack.connector.send.mockImplementation(async (data: Buffer) => {
      if (off && data.length === 2) {
        sent.push(data.toString('hex'));
        throw new Elm327Error('ELM327: NO DATA');
      }
      return send(data);
    });
    await readCodesByRef(REFS);
    sent.length = 0;
    const r = await readCodesByRef(REFS);
    expect(sent).toEqual(['010c0d05', '010c']);
    expect(r.items.every((i) => 'error' in i && i.error instanceof EcuSilentError)).toBe(true);
    expect(linkTuningOf()?.multiPid).toBe(true); // NO DATA is not a packing fault
  });

  it('one PID missing from an otherwise whole reply: only that one is read singly, multi-PID stays on', async () => {
    const { sent } = stubSession(() => Buffer.from([0x41, 0x0c, 0x1a, 0xf8, 0x05, 0x7b]));
    await readCodesByRef(REFS);
    sent.length = 0;
    const r = await readCodesByRef(REFS);
    expect(r.items.every((i) => 'value' in i)).toBe(true);
    expect(sent).toEqual(['010c0d05', '010d']);
    expect(linkTuningOf()?.multiPid).toBe(true);
    // SPEC 0084: left out twice in a row, it is read alone from then on (no wasted slot).
    await readCodesByRef(REFS);
    sent.length = 0;
    await readCodesByRef(REFS);
    expect(sent).toEqual(['010c05', '010d']);
  });
});

describe('count hint beyond the engine DIDs', () => {
  it('a gateway unit DID that answered once is asked with its frame count', async () => {
    const { pipe } = await connect({}, 'vag_gateway');
    const refs = ['PID:0C', 'DID:2203@714', 'DID:F187@714'];
    const first = await readCodesByRef(refs);
    const mark = pipe.requests.length;
    const second = await readCodesByRef(refs);
    const length = (i: number): number => {
      const item = first.items[i];
      return 'value' in item ? 3 + (item.value.rawHex?.length ?? 0) / 2 : 0;
    };
    const units = pipe.requests.slice(mark).filter((c) => c.startsWith('22'));
    expect(units[0]).toBe('222203' + '1');
    expect(length(2)).toBeGreaterThan(7); // a multi-frame answer
    expect(units[1]).toBe('22F187' + frames(length(2)).toString(16).toUpperCase());
    expect(second.items.every((i) => 'value' in i)).toBe(true);
  });

  it('single OBD reads of the alert monitor stay on 7E0 with one expected frame once the link is tuned', async () => {
    const { pipe, stack } = await connect();
    const requester = engineObdRequester(stack);
    const before = await requester.sendAll(Buffer.from([0x01, 0x0c]));
    await readCodesByRef(['PID:0C', 'PID:0D']);
    const mark = pipe.requests.length;
    const after = await requester.sendAll(Buffer.from([0x01, 0x0c]));
    expect(after).toEqual(before);
    expect(pipe.requests.slice(mark)).toEqual(['010C1']);
  });
});
