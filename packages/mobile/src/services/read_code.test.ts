// SPEC 0054: el logger persiste en SQLite fire-and-forget; aquí no hay BD.
jest.mock('@/services/log_repository', () => ({ insertLog: jest.fn(async () => undefined) }));
/**
 * SPEC 0033 (§6.2) — readCode/readCodeByRef sobre sensor_reader.ts: PID Mode
 * 01 crudo, DID de catálogo VAG (vía readDataByIdentifier, equivalente a
 * readSensor), DID raw (0x22 crudo), DTO raw sin entrada de catálogo,
 * malformadas, y serialización del transporte (mutex enqueue, NFR
 * concurrencia §2). Mocks al nivel `connector.send` / `handler.
 * readDataByIdentifier` con Buffers UDS YA decodificados (§5/§7 del
 * contrato) — NUNCA ASCII a ese nivel.
 *
 * Regla del fichero: todo deferred creado en un test se resuelve/rechaza
 * dentro del propio test — el mutex de sensor_reader es estado de módulo
 * compartido entre tests.
 */
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';
import { ProtocolError } from '@/core/exceptions/protocol_error';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';
import { InvalidSensorDataError } from '@/core/exceptions/parse_error';

const mockReadDataByIdentifier = jest.fn();
const mockSend = jest.fn();
let mockActiveSession:
  | { handler: { readDataByIdentifier: jest.Mock }; connector: { send: jest.Mock } }
  | null = null;

jest.mock('@/store/device_store', () => ({
  useDeviceStore: {
    getState: () => ({ activeSession: mockActiveSession })
  }
}));

import { readCode, readCodeByRef, parseRefString, refKey, NoActiveSessionError } from './sensor_reader';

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
  mockActiveSession = {
    handler: { readDataByIdentifier: mockReadDataByIdentifier },
    connector: { send: mockSend }
  };
});

describe('parseRefString / refKey', () => {
  it('parsea refs canónicas y devuelve null para DIDs legados', () => {
    expect(parseRefString('PID:0C')).toEqual({ kind: 'PID', code: '0C' });
    expect(parseRefString('DID:0093')).toEqual({ kind: 'DID', code: '0093' });
    expect(parseRefString('IDE00193')).toBeNull();
    expect(parseRefString('pid:0c')).toBeNull();
    expect(refKey({ kind: 'PID', code: '0C' })).toBe('PID:0C');
  });
});

describe('readCode — CA4 (sin sesión)', () => {
  it('lanza NoActiveSessionError y no toca el transporte', async () => {
    mockActiveSession = null;

    await expect(readCode({ kind: 'PID', code: '0C' })).rejects.toBeInstanceOf(NoActiveSessionError);
    expect(mockSend).not.toHaveBeenCalled();
  });
});

describe('readCode — CA1 (PID identificado, Mode 01)', () => {
  it('decodifica 41 0C 1A F8 como 1726 rpm con la fórmula del catálogo', async () => {
    mockSend.mockResolvedValue(Buffer.from([0x41, 0x0c, 0x1a, 0xf8]));

    const result = await readCode({ kind: 'PID', code: '0C' });

    expect(result).toEqual({ did: 'PID:0C', value: 1726, unit: 'rpm', withinRange: true, range: [0, 16383.75] });
    expect(mockSend).toHaveBeenCalledWith(Buffer.from([0x01, 0x0c]));
    expect(mockReadDataByIdentifier).not.toHaveBeenCalled();
  });

  it('decodifica 41 0D 78 como 120 km/h', async () => {
    mockSend.mockResolvedValue(Buffer.from([0x41, 0x0d, 0x78]));

    const result = await readCode({ kind: 'PID', code: '0D' });

    expect(result).toEqual({ did: 'PID:0D', value: 120, unit: 'km/h', withinRange: true, range: [0, 255] });
  });
});

describe('readCode — CA2 (DID VAG, equivalencia con el odxId legado (P1-9: un solo camino))', () => {
  it('DID:0093 devuelve EXACTAMENTE lo mismo que readCodeByRef(IDE00193)', async () => {
    mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x18]));

    const viaCode = await readCode({ kind: 'DID', code: '0093' });
    const viaLegacy = await readCodeByRef('IDE00193');

    expect(viaCode).toEqual(viaLegacy);
    expect(viaCode).toEqual({ did: 'IDE00193', value: 12, unit: 'bar', withinRange: true, range: [5, 16] });
    expect(mockReadDataByIdentifier).toHaveBeenNthCalledWith(1, 'IDE00193');
    expect(mockSend).not.toHaveBeenCalled();
  });
});

describe('readCode — RF4 (raw sin catálogo)', () => {
  it('PID fuera de catálogo devuelve DTO raw con rawHex', async () => {
    mockSend.mockResolvedValue(Buffer.from([0x41, 0x5b, 0x06]));

    const result = await readCode({ kind: 'PID', code: '5B' });

    expect(result).toEqual({ did: 'PID:5B', value: 1, unit: '', withinRange: true, range: [0, 0], rawHex: '06' });
  });

  it('DID fuera de catálogo lee por 0x22 crudo y devuelve DTO raw', async () => {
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

  it('DID raw con respuesta negativa 7F rechaza UDSNegativeResponseError', async () => {
    mockSend.mockResolvedValue(Buffer.from([0x7f, 0x22, 0x31]));

    await expect(readCode({ kind: 'DID', code: 'ABCD' })).rejects.toBeInstanceOf(UDSNegativeResponseError);
  });
});

describe('readCode — CA3 (malformadas)', () => {
  it('eco de PID distinto rechaza ProtocolError', async () => {
    mockSend.mockResolvedValue(Buffer.from([0x41, 0x0b, 0x12]));

    await expect(readCode({ kind: 'PID', code: '0C' })).rejects.toBeInstanceOf(ProtocolError);
  });

  it('NO DATA del ELM327 rechaza Elm327Error', async () => {
    mockSend.mockRejectedValue(new Elm327Error('ELM327: NO DATA (no response from ECU)'));

    await expect(readCode({ kind: 'PID', code: '0C' })).rejects.toBeInstanceOf(Elm327Error);
  });

  it('payload corto para la fórmula rechaza InvalidSensorDataError', async () => {
    mockSend.mockResolvedValue(Buffer.from([0x41, 0x0c, 0x1a]));

    await expect(readCode({ kind: 'PID', code: '0C' })).rejects.toBeInstanceOf(InvalidSensorDataError);
  });

  it('código con formato inválido rechaza ProtocolError sin tocar el transporte', async () => {
    await expect(readCode({ kind: 'PID', code: 'ZZ' })).rejects.toBeInstanceOf(ProtocolError);
    expect(mockSend).not.toHaveBeenCalled();
  });
});

describe('readCodeByRef — despacho (RF3/RF5)', () => {
  it('una ref canónica PID va por connector.send', async () => {
    mockSend.mockResolvedValue(Buffer.from([0x41, 0x0c, 0x1a, 0xf8]));

    const result = await readCodeByRef('PID:0C');

    expect(result.value).toBe(1726);
    expect(mockReadDataByIdentifier).not.toHaveBeenCalled();
  });

  it('un DID legado se migra a su ref canónica y va por el handler', async () => {
    mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x18]));

    const result = await readCodeByRef('IDE00193');

    expect(result.did).toBe('IDE00193');
    expect(mockSend).not.toHaveBeenCalled();
  });
});

describe('serialización del transporte (NFR concurrencia, contrato §2)', () => {
  it('dos readCode concurrentes no solapan send(): el 2º espera al 1º', async () => {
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

  it('un fallo en la cola no bloquea la lectura siguiente', async () => {
    mockSend
      .mockRejectedValueOnce(new Elm327Error('ELM327: NO DATA (no response from ECU)'))
      .mockResolvedValueOnce(Buffer.from([0x41, 0x0d, 0x78]));

    const p1 = readCode({ kind: 'PID', code: '0C' });
    const p2 = readCode({ kind: 'PID', code: '0D' });

    await expect(p1).rejects.toBeInstanceOf(Elm327Error);
    const r2 = await p2;
    expect(r2.value).toBe(120);
  });

  it('el odxId legado y readCode comparten el mismo mutex', async () => {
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
