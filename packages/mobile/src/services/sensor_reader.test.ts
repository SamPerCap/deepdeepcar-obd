/**
 * SPEC 0026 (§5, CA3/CA4) — sensor_reader.ts. REPLACES sensor_api.ts (axios):
 * reads a DID off `device_store.activeSession.handler.readDataByIdentifier`
 * and translates the raw bytes with the REAL ODX chain (ODXTranslator +
 * loadOdxFormulas), so the translator/formulas here are NOT mocked — this is
 * an integration test of the translation math against odx_formulas.json,
 * matching CA3 ("verifiable oracles against odx_formulas.json").
 *
 * Oracles (raw byte -> value), all LINEAR scale applied against
 * odx_formulas.json (verified against the JSON contents directly):
 * - IDE00193: scale 0.5, offset 0 -> raw 0x18 (24) * 0.5 = 12 bar (matches
 *   the CA5 worked example in 0024_contract.md §8.7: raw.subarray(3) = [0x18]).
 * - IDE00201: scale 1, offset 0 -> raw 150 * 1 = 150 mA (matches the value
 *   used in DashboardScreen.test.tsx's SPEC 0008 IDE00201 case).
 * - IDE00202: BITFIELD, bitPosition 0 -> raw 0x01 -> bit 0 set -> 1 (ON).
 */
const mockReadDataByIdentifier = jest.fn();
const mockInvalidateAdapterState = jest.fn();
let mockActiveSession: { handler: { readDataByIdentifier: jest.Mock }; connector?: unknown } | null = null;

jest.mock('@/lib/logger', () => ({ logWarn: jest.fn(), logError: jest.fn(), logInfo: jest.fn(), logDebug: jest.fn() }));

const mockSetEcuSilent = jest.fn();
jest.mock('@/store/device_store', () => ({
  useDeviceStore: {
    getState: () => ({ activeSession: mockActiveSession, setEcuSilent: mockSetEcuSilent })
  }
}));

import { AdapterUnsupportedError } from '@/core/exceptions/adapter_unsupported_error';
import {
  readCodeByRef,
  NoActiveSessionError,
  CodeNotSupportedError,
  EcuSilentError,
  ECU_SILENT_PROBE_MS,
  isUnsupportedResponse
} from './sensor_reader';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';

describe('sensor_reader (SPEC 0026)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockActiveSession = {
      handler: { readDataByIdentifier: mockReadDataByIdentifier },
      connector: { invalidateAdapterState: mockInvalidateAdapterState }
    };
  });

  describe('readCodeByRef with legacy odxId (CA4 — no active session)', () => {
    it('throws NoActiveSessionError when device_store.activeSession is null', async () => {
      mockActiveSession = null;

      await expect(readCodeByRef('IDE00193')).rejects.toBeInstanceOf(NoActiveSessionError);
      expect(mockReadDataByIdentifier).not.toHaveBeenCalled();
    });
  });

  describe('readCodeByRef with legacy odxId (CA3 — real ODX translation)', () => {
    it('translates IDE00193 (LINEAR HVAC pressure) to 12 bar', async () => {
      mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x18]));

      const result = await readCodeByRef('IDE00193');

      expect(mockReadDataByIdentifier).toHaveBeenCalledWith('IDE00193');
      expect(result).toEqual({ did: 'IDE00193', value: 12, unit: 'bar', withinRange: true, range: [5, 16] });
    });

    it('translates IDE00201 (LINEAR compressor current) to 150 mA', async () => {
      mockReadDataByIdentifier.mockResolvedValue(Buffer.from([150]));

      const result = await readCodeByRef('IDE00201');

      expect(result).toEqual({ did: 'IDE00201', value: 150, unit: 'mA', withinRange: true, range: [0, 300] });
    });

    it('translates IDE00202 (BITFIELD compressor state) to 1 (ON) when bit 0 is set', async () => {
      mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x01]));

      const result = await readCodeByRef('IDE00202');

      expect(result).toEqual({ did: 'IDE00202', value: 1, unit: 'boolean', withinRange: true, range: [0, 1] });
    });

    it('translates IDE00202 to 0 (OFF) when bit 0 is clear', async () => {
      mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x00]));

      const result = await readCodeByRef('IDE00202');

      expect(result.value).toBe(0);
    });

    it('flags withinRange=false for an out-of-range LINEAR reading', async () => {
      mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x3c])); // 60 * 0.5 = 30 bar, outside [5,16]

      const result = await readCodeByRef('IDE00193');

      expect(result.withinRange).toBe(false);
    });
  });

  describe('readCodeByRef with legacy odxId (error propagation)', () => {
    it('propagates a UDS/transport error from readDataByIdentifier', async () => {
      mockReadDataByIdentifier.mockRejectedValue(new Error('UDS timeout'));

      await expect(readCodeByRef('IDE00193')).rejects.toThrow('UDS timeout');
    });

    it('propagates an ODX translation error for an unregistered DID', async () => {
      mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x01]));

      await expect(readCodeByRef('IDE99999')).rejects.toThrow();
    });
  });

  describe('codes the ECU rejects (NOTES 2026-11-30)', () => {
    it('after NRC 0x31 stops requesting that code on the bus in the same session', async () => {
      mockReadDataByIdentifier.mockRejectedValue(new UDSNegativeResponseError(0x22, 0x31));
      await expect(readCodeByRef('IDE00193')).rejects.toBeInstanceOf(UDSNegativeResponseError);
      await expect(readCodeByRef('IDE00193')).rejects.toBeInstanceOf(CodeNotSupportedError);
      expect(mockReadDataByIdentifier).toHaveBeenCalledTimes(1);
    });

    it('a new session tries again', async () => {
      mockReadDataByIdentifier.mockRejectedValue(new UDSNegativeResponseError(0x22, 0x31));
      await expect(readCodeByRef('IDE00193')).rejects.toBeInstanceOf(UDSNegativeResponseError);
      mockActiveSession = { handler: { readDataByIdentifier: mockReadDataByIdentifier } };
      await expect(readCodeByRef('IDE00193')).rejects.toBeInstanceOf(UDSNegativeResponseError);
      expect(mockReadDataByIdentifier).toHaveBeenCalledTimes(2);
    });

    it('a transient error does not flag the code', async () => {
      mockReadDataByIdentifier.mockRejectedValueOnce(new Error('UDS timeout')).mockResolvedValue(Buffer.from([0x18]));
      await expect(readCodeByRef('IDE00193')).rejects.toThrow('UDS timeout');
      await expect(readCodeByRef('IDE00193')).resolves.toMatchObject({ value: 12 });
    });

    it('classifies NRC 0x31 and NO DATA as definitive; other NRCs not', () => {
      expect(isUnsupportedResponse(new UDSNegativeResponseError(0x22, 0x31))).toBe(true);
      expect(isUnsupportedResponse(new Elm327Error('ELM327: NO DATA'))).toBe(true);
      expect(isUnsupportedResponse(new UDSNegativeResponseError(0x22, 0x78))).toBe(false);
      expect(isUnsupportedResponse(new Elm327Error('ELM327: CAN ERROR'))).toBe(false);
    });
  });

  describe('ignition off: a code that answered goes NO DATA (car bundle 2026-12-02)', () => {
    const noData = (): Elm327Error => new Elm327Error('ELM327: NO DATA (no response from ECU)');
    let now = 1_000_000;
    beforeEach(() => {
      now = 1_000_000;
      jest.spyOn(Date, 'now').mockImplementation(() => now);
    });
    afterEach(() => jest.restoreAllMocks());

    it('pauses instead of flagging, probes every few seconds and resumes on the first answer', async () => {
      mockReadDataByIdentifier.mockResolvedValueOnce(Buffer.from([0x18]));
      await expect(readCodeByRef('IDE00193')).resolves.toMatchObject({ value: 12 });

      mockReadDataByIdentifier.mockRejectedValue(noData());
      await expect(readCodeByRef('IDE00193')).rejects.toBeInstanceOf(EcuSilentError);
      expect(mockSetEcuSilent).toHaveBeenLastCalledWith(true);
      expect(mockInvalidateAdapterState).toHaveBeenCalledTimes(1); // the probe sets header and filter again

      // Between probes no code touches the bus, not even one never read before.
      await expect(readCodeByRef('IDE00193')).rejects.toBeInstanceOf(EcuSilentError);
      await expect(readCodeByRef('IDE00201')).rejects.toBeInstanceOf(EcuSilentError);
      expect(mockReadDataByIdentifier).toHaveBeenCalledTimes(2);

      // A probe that still gets NO DATA keeps it silent and flags nothing, even an unseen code.
      now += ECU_SILENT_PROBE_MS;
      await expect(readCodeByRef('IDE00201')).rejects.toBeInstanceOf(EcuSilentError);
      expect(mockReadDataByIdentifier).toHaveBeenCalledTimes(3);

      // Ignition back on: the next probe answers and reading resumes.
      now += ECU_SILENT_PROBE_MS;
      mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x18]));
      await expect(readCodeByRef('IDE00193')).resolves.toMatchObject({ value: 12 });
      expect(mockSetEcuSilent).toHaveBeenLastCalledWith(false);
      await expect(readCodeByRef('IDE00201')).resolves.toBeDefined();
    });

    it('SPEC 0062: a gateway unit going NO DATA fails alone; the engine keeps reading', async () => {
      const send = jest.fn().mockResolvedValueOnce(Buffer.from([0x62, 0x10, 0x14, 0x77]));
      (mockActiveSession as unknown as Record<string, unknown>).connector = { send, isConnected: () => true };
      mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x18]));
      await expect(readCodeByRef('DID:1014@714')).resolves.toMatchObject({ value: 9.5 });

      send.mockRejectedValue(noData());
      await expect(readCodeByRef('DID:1014@714')).rejects.toBeInstanceOf(Elm327Error);
      expect(mockSetEcuSilent).not.toHaveBeenCalledWith(true);
      await expect(readCodeByRef('IDE00193')).resolves.toMatchObject({ value: 12 });
      // Gateway units are read in their default session: no 10 03 went out.
      expect(send.mock.calls.every(([data]) => (data as Buffer)[0] === 0x22)).toBe(true);
    });

    it('SPEC 0062: an answer the adapter cannot carry is flagged, not retried every poll', async () => {
      const send = jest.fn().mockRejectedValue(new AdapterUnsupportedError('no flow control'));
      (mockActiveSession as unknown as Record<string, unknown>).connector = { send, isConnected: () => true };
      await expect(readCodeByRef('DID:1800@713')).rejects.toBeInstanceOf(AdapterUnsupportedError);
      await expect(readCodeByRef('DID:1800@713')).rejects.toBeInstanceOf(CodeNotSupportedError);
      expect(send).toHaveBeenCalledTimes(1);
    });

    /** Engine connector whose `01 00` answers or not; `sent` = its requests. */
    const engineConnector = (alive: () => boolean): jest.Mock => {
      const send = jest.fn(async () => {
        if (!alive()) throw noData();
        return Buffer.from([0x41, 0x00, 0xbe, 0x3e, 0xb8, 0x13]);
      });
      (mockActiveSession as unknown as Record<string, unknown>).connector = { send, isConnected: () => true, invalidateAdapterState: mockInvalidateAdapterState };
      return send;
    };

    it('NO DATA on a code that never answered means unsupported when the engine answers 01 00', async () => {
      const send = engineConnector(() => true);
      mockReadDataByIdentifier.mockRejectedValue(noData());
      await expect(readCodeByRef('IDE00193')).rejects.toBeInstanceOf(Elm327Error);
      await expect(readCodeByRef('IDE00193')).rejects.toBeInstanceOf(CodeNotSupportedError);
      expect(mockSetEcuSilent).not.toHaveBeenCalledWith(true);
      // The engine is known to be up from then on: 01 00 is not asked again for the next missing code.
      await expect(readCodeByRef('IDE00201')).rejects.toBeInstanceOf(Elm327Error);
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('a session opened with the ignition off flags nothing; every code reads once it is on', async () => {
      let ignition = false;
      engineConnector(() => ignition);
      mockReadDataByIdentifier.mockImplementation(async () => {
        if (!ignition) throw noData();
        return Buffer.from([0x18]);
      });
      await expect(readCodeByRef('IDE00193')).rejects.toBeInstanceOf(EcuSilentError);
      expect(mockSetEcuSilent).toHaveBeenLastCalledWith(true);
      now += ECU_SILENT_PROBE_MS;
      await expect(readCodeByRef('IDE00201')).rejects.toBeInstanceOf(EcuSilentError);

      ignition = true;
      now += ECU_SILENT_PROBE_MS;
      await expect(readCodeByRef('IDE00193')).resolves.toMatchObject({ value: 12 });
      expect(mockSetEcuSilent).toHaveBeenLastCalledWith(false);
      await expect(readCodeByRef('IDE00201')).resolves.toBeDefined();
    });

    it('a missing code does not keep that session silent once the ignition is on', async () => {
      let ignition = false;
      engineConnector(() => ignition);
      mockReadDataByIdentifier.mockRejectedValue(noData());
      await expect(readCodeByRef('IDE00193')).rejects.toBeInstanceOf(EcuSilentError);
      ignition = true;
      now += ECU_SILENT_PROBE_MS;
      await expect(readCodeByRef('IDE00193')).rejects.toBeInstanceOf(Elm327Error);
      expect(mockSetEcuSilent).toHaveBeenLastCalledWith(false);
      await expect(readCodeByRef('IDE00193')).rejects.toBeInstanceOf(CodeNotSupportedError);
    });
  });
});
