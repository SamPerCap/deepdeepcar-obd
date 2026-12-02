// SPEC 0054: the logger persists to SQLite fire-and-forget; there is no DB here.
jest.mock('@/services/log_repository', () => ({ insertLog: jest.fn(async () => undefined) }));
import { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { Elm327DeviceConnector } from '@/infrastructure/ble/elm327_device_connector';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';
import { UDSHandler } from '@/infrastructure/uds_handler';
import { MapDidCodec, defaultDidMap } from '@/infrastructure/did_codec';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';

/**
 * CA5 (SPEC 0024): proves the mobile-local copies of Elm327DeviceConnector
 * and UDSHandler (DI decorators stripped, contract §2) behave identically to
 * the backend's already-green suite (packages/backend/tests/unit/
 * elm327_device_connector.test.ts + uds_handler.test.ts) for the same
 * ELM327 init + UDS session + ReadDataByIdentifier sequence, when driven by
 * a plain mocked BleBytePipe (not the real ReactNativeBleBytePipe — that is
 * covered separately in react_native_ble_byte_pipe.test.ts for CA1-CA4).
 *
 * Mock pipe pattern mirrors buildMockPipe() from the backend's
 * elm327_device_connector.test.ts: jest.fn() over open/close/isOpen/
 * writeAndRead, single `as unknown as BleBytePipe` cast.
 *
 * SPEC 0037: `connect()`/`send()` now also call `pipe.drain(...)` (RF1
 * drains leftover output before the init sequence; RF3 is a bounded
 * resync-backstop in `send()`). The mock gains a `drain` jest.fn so
 * `connect()` doesn't throw (undefined is not a function).
 */
function buildMockPipe(): {
  writeAndRead: jest.Mock;
  open: jest.Mock;
  close: jest.Mock;
  drain: jest.Mock;
  pipe: BleBytePipe;
} {
  const writeAndRead = jest.fn();
  const open = jest.fn().mockResolvedValue(undefined);
  const close = jest.fn().mockResolvedValue(undefined);
  const drain = jest.fn().mockResolvedValue(undefined);
  const pipe = { open, close, isOpen: jest.fn(), writeAndRead, drain } as unknown as BleBytePipe;
  return { writeAndRead, open, close, drain, pipe };
}

/** 8 consecutive 'OK' responses for the whole init sequence (ATZ..ATSH7E0). */
function queueCleanInit(writeAndRead: jest.Mock): void {
  for (let i = 0; i < 8; i++) {
    writeAndRead.mockResolvedValueOnce(Buffer.from('OK\r>'));
  }
}

const ADDRESS = 'AA:BB:CC:DD:EE:FF';

describe('ELM327/UDS over a mocked BleBytePipe on the mobile-local copies (SPEC 0024, CA5)', () => {
  it('runs the ELM327 init sequence, opens an extended UDS session, and reads IDE00193 -> Buffer.from([0x18]) — same result as the backend NobleBleBytePipe-based suite', async () => {
    const { writeAndRead, pipe } = buildMockPipe();
    writeAndRead
      .mockResolvedValueOnce(Buffer.from('OK\r>')) // ATZ
      .mockResolvedValueOnce(Buffer.from('OK\r>')) // ATE0
      .mockResolvedValueOnce(Buffer.from('OK\r>')) // ATL0
      .mockResolvedValueOnce(Buffer.from('OK\r>')) // ATS0
      .mockResolvedValueOnce(Buffer.from('OK\r>')) // ATH1 (P1-1)
      .mockResolvedValueOnce(Buffer.from('OK\r>')) // ATAT1 (P1-3)
      .mockResolvedValueOnce(Buffer.from('OK\r>')) // ATSP0
      .mockResolvedValueOnce(Buffer.from('OK\r>')) // ATSH7E0
      .mockResolvedValueOnce(Buffer.from('50 03\r>')) // openSession('extended') -> [0x10,0x03]
      .mockResolvedValueOnce(Buffer.from('62 00 93 18\r>')); // readDataByIdentifier('IDE00193') -> [0x22,0x00,0x93]

    const connector = new Elm327DeviceConnector(pipe);
    await connector.connect(ADDRESS);
    expect(connector.isConnected()).toBe(true);

    const initLines = writeAndRead.mock.calls.slice(0, 8).map((call) => (call[0] as Buffer).toString('ascii'));
    expect(initLines).toEqual(['ATZ\r', 'ATE0\r', 'ATL0\r', 'ATS0\r', 'ATH1\r', 'ATAT1\r', 'ATSP0\r', 'ATSH7E0\r']);

    const handler = new UDSHandler(connector, new MapDidCodec(defaultDidMap()));
    await handler.openSession('extended');
    expect((writeAndRead.mock.calls[8][0] as Buffer).toString('ascii')).toBe('1003\r');

    const result = await handler.readDataByIdentifier('IDE00193');
    expect((writeAndRead.mock.calls[9][0] as Buffer).toString('ascii')).toBe('220093\r');
    expect(result.equals(Buffer.from([0x18]))).toBe(true);
  });

  it('propagates UDSNegativeResponseError from readDataByIdentifier through the mobile-local UDSHandler, matching the backend error-path behavior', async () => {
    const { writeAndRead, pipe } = buildMockPipe();
    writeAndRead
      .mockResolvedValueOnce(Buffer.from('OK\r>')) // ATZ
      .mockResolvedValueOnce(Buffer.from('OK\r>')) // ATE0
      .mockResolvedValueOnce(Buffer.from('OK\r>')) // ATL0
      .mockResolvedValueOnce(Buffer.from('OK\r>')) // ATS0
      .mockResolvedValueOnce(Buffer.from('OK\r>')) // ATH1 (P1-1)
      .mockResolvedValueOnce(Buffer.from('OK\r>')) // ATAT1 (P1-3)
      .mockResolvedValueOnce(Buffer.from('OK\r>')) // ATSP0
      .mockResolvedValueOnce(Buffer.from('OK\r>')) // ATSH7E0
      .mockResolvedValueOnce(Buffer.from('50 03\r>')) // openSession('extended')
      .mockResolvedValueOnce(Buffer.from('7F 22 31\r>')); // readDataByIdentifier -> requestOutOfRange NRC

    const connector = new Elm327DeviceConnector(pipe);
    await connector.connect(ADDRESS);

    const handler = new UDSHandler(connector, new MapDidCodec(defaultDidMap()));
    await handler.openSession('extended');

    await expect(handler.readDataByIdentifier('IDE00193')).rejects.toBeInstanceOf(UDSNegativeResponseError);
  });
});

describe('Elm327DeviceConnector — robust reconnection (SPEC 0037: drain in connect(), resync backstop in send())', () => {
  it('CA1: reconnect desync - connect() + openSession do not throw, and drain() is called before the first init writeAndRead', async () => {
    const { writeAndRead, drain, pipe } = buildMockPipe();
    queueCleanInit(writeAndRead); // ATZ..ATSH7E0
    writeAndRead
      .mockResolvedValueOnce(Buffer.from('50 03\r>')) // openSession('extended') -> [0x10,0x03]
      .mockResolvedValueOnce(Buffer.from('62 00 93 18\r>')); // readDataByIdentifier

    const connector = new Elm327DeviceConnector(pipe);
    await expect(connector.connect(ADDRESS)).resolves.toBeUndefined();
    expect(connector.isConnected()).toBe(true);

    const handler = new UDSHandler(connector, new MapDidCodec(defaultDidMap()));
    await expect(handler.openSession('extended')).resolves.toBeUndefined();

    expect(drain).toHaveBeenCalled();
    // drain() (RF1) must happen BEFORE the first writeAndRead of the init sequence (ATZ).
    const drainOrder = drain.mock.invocationCallOrder[0];
    const firstInitWriteOrder = writeAndRead.mock.invocationCallOrder[0];
    expect(drainOrder).toBeLessThan(firstInitWriteOrder);
  });

  it('RF3: a pure status echo in send() triggers ONE drain + ONE resend, and resolves with the real hex response', async () => {
    const { writeAndRead, drain, pipe } = buildMockPipe();
    queueCleanInit(writeAndRead); // calls 0-6, drain was already called once (inside connect)

    const connector = new Elm327DeviceConnector(pipe);
    await connector.connect(ADDRESS);

    const drainCountAfterConnect = drain.mock.calls.length;
    expect(drainCountAfterConnect).toBe(1); // RF1: only the connect() drain so far

    // call 7: leftover status echo ("OK") instead of the hex data response.
    // call 8: after draining and re-sending, the real hex response of 10 03 -> 50 03.
    writeAndRead
      .mockResolvedValueOnce(Buffer.from('OK\r>'))
      .mockResolvedValueOnce(Buffer.from('50 03\r>'));

    const result = await connector.send(Buffer.from([0x10, 0x03]));

    expect(result.equals(Buffer.from([0x50, 0x03]))).toBe(true);
    // Exactly 2 writeAndRead during the send: calls 8 and 9 (10 total since connect()).
    expect(writeAndRead).toHaveBeenCalledTimes(10);
    expect((writeAndRead.mock.calls[8][0] as Buffer).toString('ascii')).toBe('1003\r');
    expect((writeAndRead.mock.calls[9][0] as Buffer).toString('ascii')).toBe('1003\r'); // re-emitido tal cual
    // drain() goes from 1 (connect) to 2 (1 resync inside the send).
    expect(drain.mock.calls.length).toBe(drainCountAfterConnect + 1);
  });

  it('CA3: persistent non-hex after the retry - send() rejects with Elm327Error after exactly 2 writeAndRead, no loop', async () => {
    const { writeAndRead, drain, pipe } = buildMockPipe();
    queueCleanInit(writeAndRead);

    const connector = new Elm327DeviceConnector(pipe);
    await connector.connect(ADDRESS);
    const drainCountAfterConnect = drain.mock.calls.length;

    // call 7 and call 8 are both a pure status echo: the resync fails to align the response.
    writeAndRead.mockResolvedValueOnce(Buffer.from('OK\r>')).mockResolvedValueOnce(Buffer.from('OK\r>'));

    await expect(connector.send(Buffer.from([0x10, 0x03]))).rejects.toBeInstanceOf(Elm327Error);

    expect(writeAndRead).toHaveBeenCalledTimes(10); // 8 init + 2 during the send (no loop)
    expect(drain.mock.calls.length).toBe(drainCountAfterConnect + 1); // a single resync drain, no more
  });

  it('CA2: connect -> disconnect -> connect cycle - pipe.close() is invoked, isConnected() drops, and the 2nd connect works the same', async () => {
    const { writeAndRead, drain, close, pipe } = buildMockPipe();
    queueCleanInit(writeAndRead); // 1er connect: calls 0-6
    queueCleanInit(writeAndRead); // 2nd connect: calls 7-13

    const connector = new Elm327DeviceConnector(pipe);
    await connector.connect(ADDRESS);
    expect(connector.isConnected()).toBe(true);
    expect(drain.mock.calls.length).toBe(1);

    await connector.disconnect();
    expect(close).toHaveBeenCalledTimes(1);
    expect(connector.isConnected()).toBe(false);

    await expect(connector.connect(ADDRESS)).resolves.toBeUndefined();
    expect(connector.isConnected()).toBe(true);
    expect(drain.mock.calls.length).toBe(2); // drain called on both connects
    expect(writeAndRead).toHaveBeenCalledTimes(16); // 8 init x 2 conexiones
  });
});
