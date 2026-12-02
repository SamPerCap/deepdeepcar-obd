import { UdsDidScanner } from '@/infrastructure/uds_did_scanner';
import { IProtocolHandler } from '@/core/interfaces/protocol_handler';
import { DidScanProgress } from '@/core/interfaces/uds_did_scanner';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import { DID_SUPPORTED_PAYLOAD } from '../mocks/discovery_responses';

function buildMockProtocol(): { readDataByIdentifier: jest.Mock; protocol: IProtocolHandler } {
  const readDataByIdentifier = jest.fn();
  const protocol = {
    openSession: jest.fn(),
    readDataByIdentifier,
    closeSession: jest.fn()
  } as unknown as IProtocolHandler;
  return { readDataByIdentifier, protocol };
}

describe('UdsDidScanner (design doc S6)', () => {
  describe('classification branches (CA2-CA5)', () => {
    it('CA2: positive response -> SUPPORTED with payloadLength/sampleBytes/id derived from hex4', async () => {
      const { readDataByIdentifier, protocol } = buildMockProtocol();
      readDataByIdentifier.mockResolvedValueOnce(DID_SUPPORTED_PAYLOAD);
      const scanner = new UdsDidScanner(protocol);

      const codes = await scanner.scanRange(0x0093, 0x0093, { delayMs: 0 });

      expect(codes).toHaveLength(1);
      expect(codes[0].kind).toBe('DID');
      expect(codes[0].id).toBe('0093');
      expect(codes[0].status).toBe('SUPPORTED');
      expect(codes[0].payloadLength).toBe(1);
      expect(codes[0].sampleBytes).toEqual([0x18]);
      expect(readDataByIdentifier).toHaveBeenCalledWith('IDE0093');
    });

    it('CA3: UDSNegativeResponseError errorCode 0x31 -> NOT_SUPPORTED (no nrc)', async () => {
      const { readDataByIdentifier, protocol } = buildMockProtocol();
      readDataByIdentifier.mockRejectedValueOnce(new UDSNegativeResponseError(0x22, 0x31));
      const scanner = new UdsDidScanner(protocol);

      const codes = await scanner.scanRange(0x0091, 0x0091, { delayMs: 0 });

      expect(codes[0].status).toBe('NOT_SUPPORTED');
      expect(codes[0].nrc).toBeUndefined();
      expect(codes[0].id).toBe('0091');
    });

    it('CA4: UDSNegativeResponseError errorCode 0x33 -> LOCKED with nrc:0x33', async () => {
      const { readDataByIdentifier, protocol } = buildMockProtocol();
      readDataByIdentifier.mockRejectedValueOnce(new UDSNegativeResponseError(0x22, 0x33));
      const scanner = new UdsDidScanner(protocol);

      const codes = await scanner.scanRange(0x0092, 0x0092, { delayMs: 0 });

      expect(codes[0].status).toBe('LOCKED');
      expect(codes[0].nrc).toBe(0x33);
    });

    it('other NRC (e.g. 0x10) -> NEGATIVE with nrc stored', async () => {
      const { readDataByIdentifier, protocol } = buildMockProtocol();
      readDataByIdentifier.mockRejectedValueOnce(new UDSNegativeResponseError(0x22, 0x10));
      const scanner = new UdsDidScanner(protocol);

      const codes = await scanner.scanRange(0x0095, 0x0095, { delayMs: 0 });

      expect(codes[0].status).toBe('NEGATIVE');
      expect(codes[0].nrc).toBe(0x10);
    });

    it('CA5: TimeoutError -> INCONCLUSIVE, and the scan continues to the next DID', async () => {
      const { readDataByIdentifier, protocol } = buildMockProtocol();
      readDataByIdentifier
        .mockRejectedValueOnce(new TimeoutError(50, 'readDataByIdentifier'))
        .mockResolvedValueOnce(DID_SUPPORTED_PAYLOAD);
      const scanner = new UdsDidScanner(protocol);

      const codes = await scanner.scanRange(0x0090, 0x0091, { delayMs: 0 });

      expect(codes).toHaveLength(2);
      expect(codes[0].status).toBe('INCONCLUSIVE');
      expect(codes[0].nrc).toBeUndefined();
      expect(codes[1].status).toBe('SUPPORTED');
      expect(readDataByIdentifier).toHaveBeenCalledTimes(2);
    });

    it('a non-classified error (e.g. UnknownDidError-like generic Error) propagates instead of being classified', async () => {
      const { readDataByIdentifier, protocol } = buildMockProtocol();
      readDataByIdentifier.mockRejectedValueOnce(new Error('boom'));
      const scanner = new UdsDidScanner(protocol);

      await expect(scanner.scanRange(0x0090, 0x0090, { delayMs: 0 })).rejects.toThrow('boom');
    });
  });

  describe('ecuAddress default and override', () => {
    it('defaults ecuAddress to "7E0" when not specified', async () => {
      const { readDataByIdentifier, protocol } = buildMockProtocol();
      readDataByIdentifier.mockResolvedValueOnce(DID_SUPPORTED_PAYLOAD);
      const scanner = new UdsDidScanner(protocol);

      const codes = await scanner.scanRange(0x0093, 0x0093, { delayMs: 0 });

      expect(codes[0].ecuAddress).toBe('7E0');
    });

    it('uses the provided ecuAddress override', async () => {
      const { readDataByIdentifier, protocol } = buildMockProtocol();
      readDataByIdentifier.mockResolvedValueOnce(DID_SUPPORTED_PAYLOAD);
      const scanner = new UdsDidScanner(protocol);

      const codes = await scanner.scanRange(0x0093, 0x0093, { delayMs: 0, ecuAddress: '7E1' });

      expect(codes[0].ecuAddress).toBe('7E1');
    });
  });

  describe('progress callback (RF9)', () => {
    it('emits {scanned,total,found} for every code in the range', async () => {
      const { readDataByIdentifier, protocol } = buildMockProtocol();
      readDataByIdentifier
        .mockResolvedValueOnce(DID_SUPPORTED_PAYLOAD)
        .mockRejectedValueOnce(new UDSNegativeResponseError(0x22, 0x31))
        .mockRejectedValueOnce(new UDSNegativeResponseError(0x22, 0x33));
      const onProgress = jest.fn<void, [DidScanProgress]>();
      const scanner = new UdsDidScanner(protocol);

      await scanner.scanRange(0x0090, 0x0092, { delayMs: 0, onProgress });

      expect(onProgress).toHaveBeenCalledTimes(3);
      expect(onProgress).toHaveBeenNthCalledWith(1, { scanned: 1, total: 3, found: 1 });
      expect(onProgress).toHaveBeenNthCalledWith(2, { scanned: 2, total: 3, found: 1 });
      expect(onProgress).toHaveBeenNthCalledWith(3, { scanned: 3, total: 3, found: 1 });
    });

    it('does not throw when onProgress is undefined', async () => {
      const { readDataByIdentifier, protocol } = buildMockProtocol();
      readDataByIdentifier.mockResolvedValueOnce(DID_SUPPORTED_PAYLOAD);
      const scanner = new UdsDidScanner(protocol);

      await expect(scanner.scanRange(0x0093, 0x0093, { delayMs: 0 })).resolves.toBeDefined();
    });
  });

  describe('pacing (CA8) — fake timers, one request in flight, delay between requests', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('waits delayMs between requests and never has more than one outstanding request', async () => {
      const { protocol } = buildMockProtocol();
      const deferred: Array<{ resolve: (v: Buffer) => void }> = [];
      const mockRead = jest.fn().mockImplementation(() => {
        return new Promise<Buffer>((resolve) => {
          deferred.push({ resolve });
        });
      });
      (protocol as unknown as { readDataByIdentifier: jest.Mock }).readDataByIdentifier = mockRead;

      const scanner = new UdsDidScanner(protocol);
      const resultPromise = scanner.scanRange(0x0090, 0x0091, { delayMs: 30 });

      // Only the first request should be in flight.
      await Promise.resolve();
      expect(mockRead).toHaveBeenCalledTimes(1);

      // Resolve first request; the second request must NOT fire until delayMs elapses.
      deferred[0].resolve(DID_SUPPORTED_PAYLOAD);
      await Promise.resolve();
      await Promise.resolve();
      expect(mockRead).toHaveBeenCalledTimes(1); // still waiting on the pacing delay

      jest.advanceTimersByTime(29);
      await Promise.resolve();
      expect(mockRead).toHaveBeenCalledTimes(1); // not yet at delayMs

      jest.advanceTimersByTime(1); // now at 30ms
      await Promise.resolve();
      await Promise.resolve();
      expect(mockRead).toHaveBeenCalledTimes(2);

      deferred[1].resolve(DID_SUPPORTED_PAYLOAD);
      const codes = await resultPromise;

      expect(codes).toHaveLength(2);
    });

    it('does not wait after the last DID in the range', async () => {
      const { readDataByIdentifier, protocol } = buildMockProtocol();
      readDataByIdentifier.mockResolvedValueOnce(DID_SUPPORTED_PAYLOAD);
      const scanner = new UdsDidScanner(protocol);

      const resultPromise = scanner.scanRange(0x0093, 0x0093, { delayMs: 30 });
      // No timer advancement needed: with only one DID, the method should resolve
      // without depending on a pending timeout.
      await Promise.resolve();
      await Promise.resolve();
      jest.runOnlyPendingTimers();
      const codes = await resultPromise;

      expect(codes).toHaveLength(1);
      expect(readDataByIdentifier).toHaveBeenCalledTimes(1);
    });
  });

  describe('CA7: AbortSignal mid-range', () => {
    it('aborting mid-range resolves with codes discovered so far, without throwing', async () => {
      const { readDataByIdentifier, protocol } = buildMockProtocol();
      const controller = new AbortController();
      readDataByIdentifier
        .mockImplementationOnce(async () => {
          controller.abort();
          return DID_SUPPORTED_PAYLOAD;
        })
        .mockResolvedValueOnce(DID_SUPPORTED_PAYLOAD)
        .mockResolvedValueOnce(DID_SUPPORTED_PAYLOAD);
      const scanner = new UdsDidScanner(protocol);

      const codes = await scanner.scanRange(0x0090, 0x0093, { delayMs: 0, signal: controller.signal });

      expect(codes).toHaveLength(1); // the in-flight request finished, but no further requests were made
      expect(readDataByIdentifier).toHaveBeenCalledTimes(1);
    });

    it('an already-aborted signal returns an empty array without calling readDataByIdentifier', async () => {
      const { readDataByIdentifier, protocol } = buildMockProtocol();
      const controller = new AbortController();
      controller.abort();
      const scanner = new UdsDidScanner(protocol);

      const codes = await scanner.scanRange(0x0090, 0x0093, { delayMs: 0, signal: controller.signal });

      expect(codes).toEqual([]);
      expect(readDataByIdentifier).not.toHaveBeenCalled();
    });
  });

  describe('empty range', () => {
    it('start > end yields an empty result without calling readDataByIdentifier', async () => {
      const { readDataByIdentifier, protocol } = buildMockProtocol();
      const scanner = new UdsDidScanner(protocol);

      const codes = await scanner.scanRange(0x0005, 0x0000, { delayMs: 0 });

      expect(codes).toEqual([]);
      expect(readDataByIdentifier).not.toHaveBeenCalled();
    });
  });
});
