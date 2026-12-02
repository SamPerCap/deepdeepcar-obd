import { UDSHandler } from '@/infrastructure/uds_handler';
import { MapDidCodec, defaultDidMap } from '@/infrastructure/did_codec';
import { IDeviceConnector } from '@/core/interfaces/device_connector';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import {
  SessionNotOpenError,
  UDSNegativeResponseError,
  UnexpectedResponseError,
  UnknownDidError
} from '@/core/exceptions/uds_error';
import { InvalidDiagnosticIdentifierError } from '@/core/exceptions/parse_error';
import { UDS_RESPONSES } from '../mocks/ble_responses';

/**
 * Mock connector pattern mandated by the design doc (D14 / "Mock connector
 * pattern" table row): jest.fn() over send(), single `as unknown` cast.
 */
function buildMockConnector(): { send: jest.Mock; connector: IDeviceConnector } {
  const send = jest.fn();
  const connector = { connect: jest.fn(), disconnect: jest.fn(), isConnected: jest.fn(), send } as unknown as IDeviceConnector;
  return { send, connector };
}

function buildHandler(connector: IDeviceConnector, overrides: Partial<{ timeoutMs: number; maxAttempts: number; retryDelayMs: number }> = {}) {
  return new UDSHandler(connector, new MapDidCodec(defaultDidMap()), {
    timeoutMs: 50,
    maxAttempts: 2,
    retryDelayMs: 10,
    ...overrides
  });
}

describe('UDSHandler (design D1-D16)', () => {
  describe('openSession (CA1)', () => {
    it('CA1: sends [0x10, 0x03] for "extended" and resolves on [0x50, 0x03]', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(UDS_RESPONSES.OPEN_SESSION);
      const handler = buildHandler(connector);

      await handler.openSession('extended');

      expect(send.mock.calls[0][0].equals(Buffer.from([0x10, 0x03]))).toBe(true);
    });

    it('sends [0x10, 0x01] for "standard" session type', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(Buffer.from([0x50, 0x01]));
      const handler = buildHandler(connector);

      await handler.openSession('standard');

      expect(send.mock.calls[0][0].equals(Buffer.from([0x10, 0x01]))).toBe(true);
    });

    it('throws UDSNegativeResponseError when the response is negative', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(UDS_RESPONSES.ERROR_OUT_OF_RANGE);
      const handler = buildHandler(connector);

      await expect(handler.openSession('extended')).rejects.toBeInstanceOf(UDSNegativeResponseError);
    });

    it('throws UnexpectedResponseError when serviceId is not 0x50', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(Buffer.from([0x99, 0x03]));
      const handler = buildHandler(connector);

      await expect(handler.openSession('extended')).rejects.toBeInstanceOf(UnexpectedResponseError);
    });
  });

  describe('readDataByIdentifier (CA2)', () => {
    it('CA2: after open, sends [0x22, 0x00, 0x93] and returns Buffer.from([0x18])', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(UDS_RESPONSES.OPEN_SESSION);
      send.mockResolvedValueOnce(UDS_RESPONSES.IDE00193_RESPONSE);
      const handler = buildHandler(connector);

      await handler.openSession('extended');
      const result = await handler.readDataByIdentifier('IDE00193');

      expect(send.mock.calls[1][0].equals(Buffer.from([0x22, 0x00, 0x93]))).toBe(true);
      expect(result.equals(Buffer.from([0x18]))).toBe(true);
    });

    it('BR2/CA7: throws SessionNotOpenError when called without an open session, and never calls send', async () => {
      const { send, connector } = buildMockConnector();
      const handler = buildHandler(connector);

      await expect(handler.readDataByIdentifier('IDE00193')).rejects.toBeInstanceOf(SessionNotOpenError);
      expect(send).not.toHaveBeenCalled();
    });

    it('throws InvalidDiagnosticIdentifierError for a malformed DID (format validated before touching the connector)', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(UDS_RESPONSES.OPEN_SESSION);
      const handler = buildHandler(connector);
      await handler.openSession('extended');

      await expect(handler.readDataByIdentifier('BADID')).rejects.toBeInstanceOf(InvalidDiagnosticIdentifierError);
      expect(send).toHaveBeenCalledTimes(1); // only the openSession call, not a read attempt
    });

    it('throws UnknownDidError for a DID with valid format but no codec mapping', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(UDS_RESPONSES.OPEN_SESSION);
      const handler = buildHandler(connector);
      await handler.openSession('extended');

      await expect(handler.readDataByIdentifier('IDE99999')).rejects.toBeInstanceOf(UnknownDidError);
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('CA4: ERROR_OUT_OF_RANGE -> UDSNegativeResponseError with message "Request Out Of Range" and errorCode 0x31', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(UDS_RESPONSES.OPEN_SESSION);
      send.mockResolvedValueOnce(UDS_RESPONSES.ERROR_OUT_OF_RANGE);
      const handler = buildHandler(connector);
      await handler.openSession('extended');

      await expect(handler.readDataByIdentifier('IDE00193')).rejects.toMatchObject({
        message: 'Request Out Of Range',
        errorCode: 0x31
      });
    });

    it('throws UnexpectedResponseError when serviceId is not 0x62', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(UDS_RESPONSES.OPEN_SESSION);
      send.mockResolvedValueOnce(Buffer.from([0x99, 0x00, 0x93, 0x18]));
      const handler = buildHandler(connector);
      await handler.openSession('extended');

      await expect(handler.readDataByIdentifier('IDE00193')).rejects.toBeInstanceOf(UnexpectedResponseError);
    });

    it('throws UnexpectedResponseError when the DID echo does not match the requested DID', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(UDS_RESPONSES.OPEN_SESSION);
      send.mockResolvedValueOnce(Buffer.from([0x62, 0xff, 0xff, 0x18]));
      const handler = buildHandler(connector);
      await handler.openSession('extended');

      await expect(handler.readDataByIdentifier('IDE00193')).rejects.toBeInstanceOf(UnexpectedResponseError);
    });
  });

  describe('closeSession (CA5)', () => {
    it('CA5: after open, sends [0x10, 0x01] and leaves the session closed', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(UDS_RESPONSES.OPEN_SESSION);
      send.mockResolvedValueOnce(UDS_RESPONSES.CLOSE_SESSION);
      const handler = buildHandler(connector);
      await handler.openSession('extended');

      await handler.closeSession();

      expect(send.mock.calls[1][0].equals(Buffer.from([0x10, 0x01]))).toBe(true);
      // session closed => next read must fail fast without calling send again
      await expect(handler.readDataByIdentifier('IDE00193')).rejects.toBeInstanceOf(SessionNotOpenError);
      expect(send).toHaveBeenCalledTimes(2);
    });

    it('CA5: is a no-op (does not call send) when no session is open', async () => {
      const { send, connector } = buildMockConnector();
      const handler = buildHandler(connector);

      await handler.closeSession();

      expect(send).not.toHaveBeenCalled();
    });

    it('D12: leaves sessionOpen=false even if the close send() rejects (session state always cleaned up)', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(UDS_RESPONSES.OPEN_SESSION);
      send.mockRejectedValueOnce(new Error('transport blew up'));
      const handler = buildHandler(connector);
      await handler.openSession('extended');

      await expect(handler.closeSession()).rejects.toThrow('transport blew up');

      // sessionOpen is now false -> closeSession() again is a no-op (no further send)
      send.mockClear();
      await handler.closeSession();
      expect(send).not.toHaveBeenCalled();
    });
  });

  describe('CA6: multiple reads reuse the session without reopening', () => {
    it('open once, read IDE00193 then IDE00201 -> exactly 3 sends (open + 2 reads), no reopen', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(UDS_RESPONSES.OPEN_SESSION);
      send.mockResolvedValueOnce(UDS_RESPONSES.IDE00193_RESPONSE);
      send.mockResolvedValueOnce(UDS_RESPONSES.IDE00201_RESPONSE);
      const handler = buildHandler(connector);

      await handler.openSession('extended');
      const first = await handler.readDataByIdentifier('IDE00193');
      const second = await handler.readDataByIdentifier('IDE00201');

      expect(send).toHaveBeenCalledTimes(3);
      expect(first.equals(Buffer.from([0x18]))).toBe(true);
      expect(second.equals(Buffer.from([0x32]))).toBe(true);
      expect(send.mock.calls[0][0].equals(Buffer.from([0x10, 0x03]))).toBe(true);
      expect(send.mock.calls[1][0].equals(Buffer.from([0x22, 0x00, 0x93]))).toBe(true);
      expect(send.mock.calls[2][0].equals(Buffer.from([0x22, 0x00, 0x01]))).toBe(true);
    });
  });

  describe('timeout and retry (CA3/CA7, D5-D7)', () => {
    // Real short timers per design's recommended alternative (no fake timers):
    // send() returns a promise that never resolves, timeoutMs/retryDelayMs are small.

    it('CA3/CA7: send() that never resolves -> TimeoutError after exactly maxAttempts (2) send calls', async () => {
      const { send, connector } = buildMockConnector();
      send.mockReturnValue(new Promise<Buffer>(() => {})); // never resolves
      const handler = buildHandler(connector, { timeoutMs: 20, retryDelayMs: 5, maxAttempts: 2 });

      await expect(handler.openSession('extended')).rejects.toBeInstanceOf(TimeoutError);
      expect(send).toHaveBeenCalledTimes(2);
    });

    it('CA7: timeout on 1st attempt, success on 2nd -> operation resolves OK, send called exactly 2 times', async () => {
      const { send, connector } = buildMockConnector();
      send
        .mockReturnValueOnce(new Promise<Buffer>(() => {})) // 1st attempt: never resolves -> times out
        .mockResolvedValueOnce(UDS_RESPONSES.OPEN_SESSION); // 2nd attempt: succeeds
      const handler = buildHandler(connector, { timeoutMs: 20, retryDelayMs: 5, maxAttempts: 2 });

      await expect(handler.openSession('extended')).resolves.toBeUndefined();
      expect(send).toHaveBeenCalledTimes(2);
    });

    it('CA7: a non-timeout error (UDSNegativeResponseError) is NOT retried -> send called exactly 1 time', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(UDS_RESPONSES.ERROR_OUT_OF_RANGE);
      const handler = buildHandler(connector, { timeoutMs: 20, retryDelayMs: 5, maxAttempts: 2 });

      await expect(handler.openSession('extended')).rejects.toBeInstanceOf(UDSNegativeResponseError);
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('D12.1: timeout in openSession -> readDataByIdentifier is never attempted (session never opens)', async () => {
      const { send, connector } = buildMockConnector();
      send.mockReturnValue(new Promise<Buffer>(() => {}));
      const handler = buildHandler(connector, { timeoutMs: 20, retryDelayMs: 5, maxAttempts: 2 });

      await expect(handler.openSession('extended')).rejects.toBeInstanceOf(TimeoutError);
      const callsAfterOpenTimeout = send.mock.calls.length;

      await expect(handler.readDataByIdentifier('IDE00193')).rejects.toBeInstanceOf(SessionNotOpenError);
      expect(send).toHaveBeenCalledTimes(callsAfterOpenTimeout); // no additional send from the read attempt
    });
  });
});
