/**
 * SPEC 0036 (contract §4) — uds_did_scanner.ts: raw UDS 0x22 DID probing
 * over IDeviceConnector.send (no MapDidCodec / IProtocolHandler), mirroring
 * ObdPidScanner's raw-read pattern (SPEC 0033 raw_read_codec). NEW file —
 * before this SPEC the scanner was only covered indirectly by
 * code_discovery_service.test.ts via a mocked IUdsDidScanner interface.
 *
 * Covers CA1 (sweeps a numeric DID range without aborting — the pre-0036
 * bug re-threw UnknownDidError from readDataByIdentifier('IDE####') and
 * killed the whole discovery run), CA2 (status classification: SUPPORTED /
 * NOT_SUPPORTED / LOCKED / NEGATIVE / INCONCLUSIVE-by-timeout), CA3 (exact
 * raw request bytes [0x22, hi, lo]), the §1 decision (Elm327Error / "NO
 * DATA" classifies INCONCLUSIVE without aborting the sweep — the second,
 * more likely, real-hardware path to the same bug), and cooperative abort.
 */
import { UdsDidScanner } from './uds_did_scanner';
import { IDeviceConnector } from '@/core/interfaces/device_connector';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';

/** Echoes back [0x62, hi, lo, 0x18] for whatever DID was requested — a generic SUPPORTED reply usable for any DID in a range. */
function echoSupported(req: Buffer): Promise<Buffer> {
  return Promise.resolve(Buffer.from([0x62, req[1], req[2], 0x18]));
}

function buildConnector(send: jest.Mock): IDeviceConnector {
  return {
    connect: jest.fn(),
    disconnect: jest.fn(),
    isConnected: jest.fn().mockReturnValue(true),
    send
  };
}

describe('UdsDidScanner (SPEC 0036)', () => {
  describe('CA1 — recorre el rango sin abortar', () => {
    it('devuelve 6 DiscoveredCode para 0x0000-0x0005 sin lanzar (bug pre-0036: UnknownDidError abortaba todo)', async () => {
      const send = jest.fn().mockImplementation(echoSupported);
      const scanner = new UdsDidScanner(buildConnector(send));

      const codes = await scanner.scanRange(0x0000, 0x0005, { delayMs: 0 });

      expect(codes).toHaveLength(6);
      expect(codes.every((c) => c.status === 'SUPPORTED')).toBe(true);
      expect(send).toHaveBeenCalledTimes(6);
    });
  });

  describe('CA3 — bytes de petición exactos', () => {
    it('llama a send con Buffer.from([0x22, 0x00, 0x93]) para el DID 0093', async () => {
      const send = jest.fn().mockImplementation(echoSupported);
      const scanner = new UdsDidScanner(buildConnector(send));

      await scanner.scanRange(0x0093, 0x0093, { delayMs: 0 });

      expect(send).toHaveBeenCalledTimes(1);
      expect(send.mock.calls[0][0]).toEqual(Buffer.from([0x22, 0x00, 0x93]));
    });
  });

  describe('CA2 — clasificación de estado', () => {
    it('SUPPORTED: payloadLength y sampleBytes desde el payload crudo (0x62 00 93 18)', async () => {
      const send = jest.fn().mockResolvedValue(Buffer.from([0x62, 0x00, 0x93, 0x18]));
      const scanner = new UdsDidScanner(buildConnector(send));

      const [code] = await scanner.scanRange(0x0093, 0x0093, { delayMs: 0 });

      expect(code.status).toBe('SUPPORTED');
      expect(code.id).toBe('0093');
      expect(code.payloadLength).toBe(1);
      expect(code.sampleBytes).toEqual([0x18]);
    });

    it('NOT_SUPPORTED: 7F 22 31 (Request Out Of Range)', async () => {
      const send = jest.fn().mockResolvedValue(Buffer.from([0x7f, 0x22, 0x31]));
      const scanner = new UdsDidScanner(buildConnector(send));

      const [code] = await scanner.scanRange(0x0093, 0x0093, { delayMs: 0 });

      expect(code.status).toBe('NOT_SUPPORTED');
    });

    it('LOCKED: 7F 22 33 (Security Access Denied), conserva el NRC', async () => {
      const send = jest.fn().mockResolvedValue(Buffer.from([0x7f, 0x22, 0x33]));
      const scanner = new UdsDidScanner(buildConnector(send));

      const [code] = await scanner.scanRange(0x0093, 0x0093, { delayMs: 0 });

      expect(code.status).toBe('LOCKED');
      expect(code.nrc).toBe(0x33);
    });

    it('NEGATIVE: 7F 22 78 (cualquier otro NRC), conserva el NRC', async () => {
      const send = jest.fn().mockResolvedValue(Buffer.from([0x7f, 0x22, 0x78]));
      const scanner = new UdsDidScanner(buildConnector(send));

      const [code] = await scanner.scanRange(0x0093, 0x0093, { delayMs: 0 });

      expect(code.status).toBe('NEGATIVE');
      expect(code.nrc).toBe(0x78);
    });

    it('INCONCLUSIVE: timeout de transporte', async () => {
      const send = jest.fn().mockRejectedValue(new TimeoutError(1000));
      const scanner = new UdsDidScanner(buildConnector(send));

      const [code] = await scanner.scanRange(0x0093, 0x0093, { delayMs: 0 });

      expect(code.status).toBe('INCONCLUSIVE');
    });
  });

  describe('§1 — Elm327Error (NO DATA) clasifica INCONCLUSIVE y el barrido continúa', () => {
    it('un DID que responde NO DATA no aborta; los siguientes DIDs del rango se siguen sondeando', async () => {
      const send = jest
        .fn()
        .mockRejectedValueOnce(new Elm327Error('ELM327: NO DATA (no response from ECU)'))
        .mockImplementation(echoSupported);
      const scanner = new UdsDidScanner(buildConnector(send));

      const codes = await scanner.scanRange(0x0000, 0x0002, { delayMs: 0 });

      expect(codes).toHaveLength(3);
      expect(codes[0].status).toBe('INCONCLUSIVE');
      expect(codes[1].status).toBe('SUPPORTED');
      expect(codes[2].status).toBe('SUPPORTED');
      expect(send).toHaveBeenCalledTimes(3);
    });
  });

  describe('abort cooperativo', () => {
    it('con signal.aborted a mitad del rango, devuelve los codes hasta ese punto y no lanza', async () => {
      const controller = new AbortController();
      const send = jest.fn().mockImplementation((req: Buffer) => {
        if (req[2] === 0x01) controller.abort();
        return echoSupported(req);
      });
      const scanner = new UdsDidScanner(buildConnector(send));

      const codes = await scanner.scanRange(0x0000, 0x0005, { delayMs: 0, signal: controller.signal });

      expect(codes).toHaveLength(2);
      expect(send).toHaveBeenCalledTimes(2);
    });
  });
});
