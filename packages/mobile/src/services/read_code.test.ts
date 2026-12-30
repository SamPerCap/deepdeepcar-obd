// SPEC 0054: the logger persists to SQLite fire-and-forget; there is no DB here.
jest.mock('@/services/log_repository', () => ({ insertLog: jest.fn(async () => undefined) }));
/**
 * SPEC 0033 (§6.2) — readCode/readCodeByRef over sensor_reader.ts: raw PID Mode
 * 01, VAG catalog DID (via readDataByIdentifier, equivalent to
 * readSensor), raw DID (raw 0x22), raw DTO without catalog entry,
 * malformed ones, and transport serialisation (mutex enqueue, NFR
 * concurrency §2). Mocks at the `connector.send` / `handler.
 * readDataByIdentifier` level with ALREADY decoded UDS Buffers (§5/§7 of the
 * contract) — NEVER ASCII at that level.
 *
 * File rule: every deferred created in a test is resolved/rejected
 * inside the test itself — the sensor_reader mutex is module state
 * shared between tests.
 */
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';
import { ProtocolError } from '@/core/exceptions/protocol_error';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';
import { InvalidSensorDataError } from '@/core/exceptions/parse_error';

const mockReadDataByIdentifier = jest.fn();
const mockSend = jest.fn();
const mockEnsureSession = jest.fn(async () => 'extended');
let mockSessionState = 'extended';
let mockActiveSession:
  | {
      handler: { readDataByIdentifier: jest.Mock; ensureSession: jest.Mock; sessionState: () => string };
      connector: { send: jest.Mock; isConnected: () => boolean };
    }
  | null = null;

jest.mock('@/store/device_store', () => ({
  useDeviceStore: {
    getState: () => ({ activeSession: mockActiveSession })
  }
}));

import { readCode, readCodeByRef, parseRefString, refKey, NoActiveSessionError, decodePidData } from './sensor_reader';
import { disposeEcuSessions } from './ecu_sessions';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSessionState = 'extended';
  mockActiveSession = {
    handler: { readDataByIdentifier: mockReadDataByIdentifier, ensureSession: mockEnsureSession, sessionState: () => mockSessionState },
    connector: { send: mockSend, isConnected: () => true }
  };
});

describe('parseRefString / refKey', () => {
  it('parses canonical refs and returns null for legacy DIDs', () => {
    expect(parseRefString('PID:0C')).toEqual({ kind: 'PID', code: '0C' });
    expect(parseRefString('DID:0093')).toEqual({ kind: 'DID', code: '0093' });
    expect(parseRefString('IDE00193')).toBeNull();
    expect(parseRefString('pid:0c')).toBeNull();
    expect(refKey({ kind: 'PID', code: '0C' })).toBe('PID:0C');
  });
  it('SPEC 0057: another ECU travels as an @ECU suffix; 7E0 is the plain key', () => {
    expect(parseRefString('DID:0030@7E1')).toEqual({ kind: 'DID', code: '0030', ecu: '7E1' });
    expect(parseRefString('DID:0030@7E0')).toEqual({ kind: 'DID', code: '0030' });
    expect(refKey({ kind: 'DID', code: '0030', ecu: '7E1' })).toBe('DID:0030@7E1');
    expect(refKey({ kind: 'DID', code: '0030', ecu: '7E0' })).toBe('DID:0030');
  });
});

describe('readCode — per-ECU routing (SPEC 0057)', () => {
  afterEach(() => {
    if (mockActiveSession) disposeEcuSessions(mockActiveSession as unknown as VgateStack);
  });

  it('a raw engine DID opens the session first when none is open, in its own operation', async () => {
    mockSessionState = 'none';
    mockSend.mockResolvedValue(Buffer.from([0x62, 0xab, 0xcd, 0x01]));
    await readCode({ kind: 'DID', code: 'ABCD' });
    expect(mockEnsureSession).toHaveBeenCalledTimes(1);
    expect(mockSend).toHaveBeenCalledWith(Buffer.from([0x22, 0xab, 0xcd]));
  });

  it('a DID of 7E1 goes to 7E1: 10 03 then 22, raw (no catalog identification)', async () => {
    mockSend.mockImplementation(async (data: Buffer) =>
      data[0] === 0x10 ? Buffer.from([0x50, 0x03, 0x00, 0x32, 0x01, 0xf4]) : Buffer.from([0x62, 0x00, 0x93, 0x05])
    );
    const result = await readCode({ kind: 'DID', code: '0093', ecu: '7E1' });
    expect(mockSend.mock.calls).toEqual([
      [Buffer.from([0x10, 0x03]), '7E1'],
      [Buffer.from([0x22, 0x00, 0x93]), '7E1']
    ]);
    expect(mockReadDataByIdentifier).not.toHaveBeenCalled();
    expect(result).toEqual(expect.objectContaining({ did: 'DID:0093@7E1', rawHex: '05' }));
  });

  it('a PID cannot be addressed to another ECU', async () => {
    await expect(readCode({ kind: 'PID', code: '0C', ecu: '7E1' })).rejects.toThrow(/cannot be addressed/);
    expect(mockSend).not.toHaveBeenCalled();
  });
});

describe('readCode — CA4 (no session)', () => {
  it('throws NoActiveSessionError and does not touch the transport', async () => {
    mockActiveSession = null;

    await expect(readCode({ kind: 'PID', code: '0C' })).rejects.toBeInstanceOf(NoActiveSessionError);
    expect(mockSend).not.toHaveBeenCalled();
  });
});

describe('readCode — CA1 (PID identificado, Mode 01)', () => {
  it('decodes 41 0C 1A F8 as 1726 rpm with the catalog formula', async () => {
    mockSend.mockResolvedValue(Buffer.from([0x41, 0x0c, 0x1a, 0xf8]));

    const result = await readCode({ kind: 'PID', code: '0C' });

    expect(result).toEqual({ did: 'PID:0C', value: 1726, unit: 'rpm', withinRange: true, range: [0, 16383.75] });
    expect(mockSend).toHaveBeenCalledWith(Buffer.from([0x01, 0x0c]));
    expect(mockReadDataByIdentifier).not.toHaveBeenCalled();
  });

  it('decodes 41 0D 78 as 120 km/h', async () => {
    mockSend.mockResolvedValue(Buffer.from([0x41, 0x0d, 0x78]));

    const result = await readCode({ kind: 'PID', code: '0D' });

    expect(result).toEqual({ did: 'PID:0D', value: 120, unit: 'km/h', withinRange: true, range: [0, 255] });
  });
});

describe('readCode — CA2 (VAG DID, equivalence with the legacy odxId (P1-9: a single path))', () => {
  it('DID:0093 returns EXACTLY the same as readCodeByRef(IDE00193)', async () => {
    mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x18]));

    const viaCode = await readCode({ kind: 'DID', code: '0093' });
    const viaLegacy = await readCodeByRef('IDE00193');

    expect(viaCode).toEqual(viaLegacy);
    expect(viaCode).toEqual({ did: 'IDE00193', value: 12, unit: 'bar', withinRange: true, range: [5, 16] });
    expect(mockReadDataByIdentifier).toHaveBeenNthCalledWith(1, 'IDE00193');
    expect(mockSend).not.toHaveBeenCalled();
  });
});

describe('readCode — RF4 (raw without catalog)', () => {
  it('PID outside the catalog returns raw DTO with rawHex', async () => {
    mockSend.mockResolvedValue(Buffer.from([0x41, 0x5b, 0x06]));

    const result = await readCode({ kind: 'PID', code: '5B' });

    expect(result).toEqual({ did: 'PID:5B', value: 1, unit: '', withinRange: true, range: [0, 0], rawHex: '06' });
  });

  it('DID outside the catalog reads via raw 0x22 and returns raw DTO', async () => {
    mockSend.mockResolvedValue(Buffer.from([0x62, 0xab, 0xcd, 0x01, 0x02]));

    const result = await readCode({ kind: 'DID', code: 'ABCD' });

    expect(result).toEqual({
      did: 'DID:ABCD',
      value: 2,
      unit: '',
      withinRange: true,
      range: [0, 0],
      rawHex: '0102'
    });
    expect(mockSend).toHaveBeenCalledWith(Buffer.from([0x22, 0xab, 0xcd]));
    expect(mockReadDataByIdentifier).not.toHaveBeenCalled();
  });

  it('raw DID with negative response 7F rejects UDSNegativeResponseError', async () => {
    mockSend.mockResolvedValue(Buffer.from([0x7f, 0x22, 0x31]));

    await expect(readCode({ kind: 'DID', code: 'ABCD' })).rejects.toBeInstanceOf(UDSNegativeResponseError);
  });
});

describe('readCode — CA3 (malformadas)', () => {
  it('echo of a different PID rejects ProtocolError', async () => {
    mockSend.mockResolvedValue(Buffer.from([0x41, 0x0b, 0x12]));

    await expect(readCode({ kind: 'PID', code: '0C' })).rejects.toBeInstanceOf(ProtocolError);
  });

  it('ELM327 NO DATA rejects Elm327Error (the engine is up: it answers 01 00)', async () => {
    mockSend
      .mockRejectedValueOnce(new Elm327Error('ELM327: NO DATA (no response from ECU)'))
      .mockResolvedValueOnce(Buffer.from([0x41, 0x00, 0xbe, 0x3e, 0xb8, 0x13]));

    await expect(readCode({ kind: 'PID', code: '0C' })).rejects.toBeInstanceOf(Elm327Error);
  });

  it('payload too short for the formula rejects InvalidSensorDataError', async () => {
    mockSend.mockResolvedValue(Buffer.from([0x41, 0x0c, 0x1a]));

    await expect(readCode({ kind: 'PID', code: '0C' })).rejects.toBeInstanceOf(InvalidSensorDataError);
  });

  it('code with invalid format rejects ProtocolError without touching the transport', async () => {
    await expect(readCode({ kind: 'PID', code: 'ZZ' })).rejects.toBeInstanceOf(ProtocolError);
    expect(mockSend).not.toHaveBeenCalled();
  });
});

describe('per-vehicle corrections (SPEC 0079 AC3)', () => {
  const pct = (raw: number): number => (raw * 100) / 255;
  // The catalog translator rounds to one decimal before the correction (66.7, 21.6): oracles at 0.1.

  it('PID 2F on the Ibiza is scaled ×1.5 and capped at 100, keeping the original', async () => {
    mockSend.mockResolvedValue(Buffer.from([0x41, 0x2f, 170]));
    const full = await readCodeByRef('PID:2F');
    expect(full.value).toBe(Math.min(100, pct(170) * 1.5));
    expect(full.originalValue).toBeCloseTo(pct(170), 1);
    expect(full.withinRange).toBe(true);

    mockSend.mockResolvedValue(Buffer.from([0x41, 0x2f, 55]));
    const low = await readCodeByRef('PID:2F');
    expect(Math.abs(low.value - pct(55) * 1.5)).toBeLessThan(0.1);
    expect(low.originalValue).toBeCloseTo(pct(55), 1);
  });

  it('a code without correction carries no originalValue', async () => {
    mockSend.mockResolvedValue(Buffer.from([0x41, 0x0c, 0x1a, 0xf8]));
    const r = await readCodeByRef('PID:0C');
    expect(r).not.toHaveProperty('originalValue');
  });

  it('decodePidData applies it too (freeze frame)', () => {
    expect(decodePidData('2F', Buffer.from([170]))?.value).toBe(Math.min(100, pct(170) * 1.5));
    expect(decodePidData('0D', Buffer.from([0x78]))?.value).toBe(0x78);
  });
});

describe('readCodeByRef — despacho (RF3/RF5)', () => {
  it('a canonical PID ref goes through connector.send', async () => {
    mockSend.mockResolvedValue(Buffer.from([0x41, 0x0c, 0x1a, 0xf8]));

    const result = await readCodeByRef('PID:0C');

    expect(result.value).toBe(1726);
    expect(mockReadDataByIdentifier).not.toHaveBeenCalled();
  });

  it('a legacy DID is migrated to its canonical ref and goes through the handler', async () => {
    mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x18]));

    const result = await readCodeByRef('IDE00193');

    expect(result.did).toBe('IDE00193');
    expect(mockSend).not.toHaveBeenCalled();
  });
});

describe('transport serialisation (NFR concurrency, contract §2)', () => {
  it('two concurrent readCode calls do not overlap send(): the 2nd waits for the 1st', async () => {
    const first = deferred<Buffer>();
    mockSend.mockReturnValueOnce(first.promise).mockResolvedValueOnce(Buffer.from([0x41, 0x0d, 0x78]));

    const p1 = readCode({ kind: 'PID', code: '0C' });
    const p2 = readCode({ kind: 'PID', code: '0D' });

    await Promise.resolve();
    expect(mockSend).toHaveBeenCalledTimes(1);

    first.resolve(Buffer.from([0x41, 0x0c, 0x1a, 0xf8]));

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(r1.value).toBe(1726);
    expect(r2.value).toBe(120);
  });

  it('a failure in the queue does not block the next read', async () => {
    mockSend
      .mockRejectedValueOnce(new Elm327Error('ELM327: NO DATA (no response from ECU)'))
      .mockResolvedValueOnce(Buffer.from([0x41, 0x0d, 0x78]));

    const p1 = readCode({ kind: 'PID', code: '0C' });
    const p2 = readCode({ kind: 'PID', code: '0D' });

    await expect(p1).rejects.toBeInstanceOf(Elm327Error);
    const r2 = await p2;
    expect(r2.value).toBe(120);
  });

  it('the legacy odxId and readCode share the same mutex', async () => {
    const first = deferred<Buffer>();
    mockReadDataByIdentifier.mockReturnValueOnce(first.promise);
    mockSend.mockResolvedValueOnce(Buffer.from([0x41, 0x0d, 0x78]));

    const p1 = readCodeByRef('IDE00193');
    const p2 = readCode({ kind: 'PID', code: '0D' });

    await Promise.resolve();
    expect(mockSend).not.toHaveBeenCalled();

    first.resolve(Buffer.from([0x18]));

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.value).toBe(12);
    expect(r2.value).toBe(120);
    expect(mockSend).toHaveBeenCalledTimes(1);
  });
});
