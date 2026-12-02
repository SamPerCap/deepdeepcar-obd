import { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';
import {
  Elm327DeviceConnector,
  Elm327ConnectorOptions,
  DEFAULT_ELM327_OPTIONS
} from '@/infrastructure/ble/elm327_device_connector';
import { ConnectionError } from '@/core/exceptions/connection_error';

/**
 * Unit tests for Elm327DeviceConnector (SPEC 0011, §4 / §6.2). Mocked
 * BleBytePipe pattern mirrors buildMockConnector() from uds_handler.test.ts:
 * jest.fn() over each pipe method, single `as unknown as BleBytePipe` cast.
 */
function buildMockPipe(): { writeAndRead: jest.Mock; open: jest.Mock; close: jest.Mock; pipe: BleBytePipe } {
  const writeAndRead = jest.fn();
  const open = jest.fn().mockResolvedValue(undefined);
  const close = jest.fn().mockResolvedValue(undefined);
  const pipe = { open, close, isOpen: jest.fn(), writeAndRead } as unknown as BleBytePipe;
  return { writeAndRead, open, close, pipe };
}

describe('Elm327DeviceConnector (SPEC 0011)', () => {
  describe('connect() — init sequence (§6.2)', () => {
    it('opens the pipe once, before any writeAndRead call, and issues the default init sequence + ATSH in exact order (7 calls), ending isConnected() true', async () => {
      const { writeAndRead, open, pipe } = buildMockPipe();
      writeAndRead.mockResolvedValue(Buffer.from('OK\r>'));
      const connector = new Elm327DeviceConnector(pipe, DEFAULT_ELM327_OPTIONS);

      await connector.connect('AA:BB');

      expect(open).toHaveBeenCalledTimes(1);
      expect(open).toHaveBeenCalledWith('AA:BB');
      expect(open.mock.invocationCallOrder[0]).toBeLessThan(writeAndRead.mock.invocationCallOrder[0]);

      expect(writeAndRead).toHaveBeenCalledTimes(7);
      const lines = writeAndRead.mock.calls.map((call) => (call[0] as Buffer).toString('ascii'));
      expect(lines).toEqual([
        'ATZ\r',
        'ATE0\r',
        'ATL0\r',
        'ATS0\r',
        'ATH0\r',
        'ATSP0\r',
        'ATSH7E0\r'
      ]);

      expect(connector.isConnected()).toBe(true);
    });

    it('applies DEFAULT_ELM327_OPTIONS when constructed with only the pipe (default-parameter branch)', async () => {
      const { writeAndRead, pipe } = buildMockPipe();
      writeAndRead.mockResolvedValue(Buffer.from('OK\r>'));
      const connector = new Elm327DeviceConnector(pipe); // single-arg: exercises @unmanaged() default

      await connector.connect('AA:BB');

      const lines = writeAndRead.mock.calls.map((call) => (call[0] as Buffer).toString('ascii'));
      expect(lines).toEqual([
        'ATZ\r',
        'ATE0\r',
        'ATL0\r',
        'ATS0\r',
        'ATH0\r',
        'ATSP0\r',
        'ATSH7E0\r'
      ]);
      expect(connector.isConnected()).toBe(true);
    });

    it('uses a custom header + initSequence, calling only those AT commands + ATSH<header> (2 calls) — proves OCP', async () => {
      const { writeAndRead, pipe } = buildMockPipe();
      writeAndRead.mockResolvedValue(Buffer.from('OK\r>'));
      const options: Elm327ConnectorOptions = { header: '18DB33F1', initSequence: ['ATE0'] };
      const connector = new Elm327DeviceConnector(pipe, options);

      await connector.connect('AA:BB');

      expect(writeAndRead).toHaveBeenCalledTimes(2);
      const lines = writeAndRead.mock.calls.map((call) => (call[0] as Buffer).toString('ascii'));
      expect(lines).toEqual(['ATE0\r', 'ATSH18DB33F1\r']);
      expect(connector.isConnected()).toBe(true);
    });

    it('locks D4: ATZ replies with a version banner ("ELM327 v1.5\\r>"), not "OK", and connect() still succeeds', async () => {
      const { writeAndRead, pipe } = buildMockPipe();
      writeAndRead
        .mockResolvedValueOnce(Buffer.from('ELM327 v1.5\r>')) // ATZ
        .mockResolvedValue(Buffer.from('OK\r>')); // remaining init cmds
      const connector = new Elm327DeviceConnector(pipe, DEFAULT_ELM327_OPTIONS);

      await expect(connector.connect('AA:BB')).resolves.toBeUndefined();

      expect(connector.isConnected()).toBe(true);
      expect((writeAndRead.mock.calls[0][0] as Buffer).toString('ascii')).toBe('ATZ\r');
    });

    it('rejects with Elm327Error when an init command resolves with an error token ("?\\r>"), and isConnected() stays false', async () => {
      const { writeAndRead, pipe } = buildMockPipe();
      writeAndRead
        .mockResolvedValueOnce(Buffer.from('OK\r>')) // ATZ
        .mockResolvedValueOnce(Buffer.from('?\r>')); // ATE0 fails
      const connector = new Elm327DeviceConnector(pipe, DEFAULT_ELM327_OPTIONS);

      await expect(connector.connect('AA:BB')).rejects.toBeInstanceOf(Elm327Error);
      expect(connector.isConnected()).toBe(false);
    });

    it('propagates a pipe.open() rejection (ConnectionError) without issuing any writeAndRead', async () => {
      const { writeAndRead, open, pipe } = buildMockPipe();
      const openFailure = new ConnectionError('BLE open failed');
      open.mockRejectedValueOnce(openFailure);
      const connector = new Elm327DeviceConnector(pipe, DEFAULT_ELM327_OPTIONS);

      await expect(connector.connect('AA:BB')).rejects.toBe(openFailure);
      expect(writeAndRead).not.toHaveBeenCalled();
      expect(connector.isConnected()).toBe(false);
    });
  });

  describe('send() (§6.2)', () => {
    async function connectedConnector() {
      const { writeAndRead, open, close, pipe } = buildMockPipe();
      writeAndRead.mockResolvedValue(Buffer.from('OK\r>'));
      const connector = new Elm327DeviceConnector(pipe, DEFAULT_ELM327_OPTIONS);
      await connector.connect('AA:BB');
      writeAndRead.mockClear();
      return { writeAndRead, open, close, pipe, connector };
    }

    it('sends [0x22,0x00,0x93] as exact request line "220093\\r" and decodes "62 00 93 18\\r>" -> [0x62,0x00,0x93,0x18]', async () => {
      const { writeAndRead, connector } = await connectedConnector();
      writeAndRead.mockResolvedValueOnce(Buffer.from('62 00 93 18\r>'));

      const result = await connector.send(Buffer.from([0x22, 0x00, 0x93]));

      expect((writeAndRead.mock.calls[0][0] as Buffer).toString('ascii')).toBe('220093\r');
      expect(result.equals(Buffer.from([0x62, 0x00, 0x93, 0x18]))).toBe(true);
    });

    it('sends [0x10,0x03] as exact request line "1003\\r" and decodes "50 03\\r>" -> [0x50,0x03]', async () => {
      const { writeAndRead, connector } = await connectedConnector();
      writeAndRead.mockResolvedValueOnce(Buffer.from('50 03\r>'));

      const result = await connector.send(Buffer.from([0x10, 0x03]));

      expect((writeAndRead.mock.calls[0][0] as Buffer).toString('ascii')).toBe('1003\r');
      expect(result.equals(Buffer.from([0x50, 0x03]))).toBe(true);
    });

    it('passes through a negative UDS response ("7F 22 31\\r>") as data, without throwing', async () => {
      const { writeAndRead, connector } = await connectedConnector();
      writeAndRead.mockResolvedValueOnce(Buffer.from('7F 22 31\r>'));

      const result = await connector.send(Buffer.from([0x22, 0x00, 0x93]));

      expect(result.equals(Buffer.from([0x7f, 0x22, 0x31]))).toBe(true);
    });

    it('rejects with Elm327Error when the wire response is an error token ("NO DATA\\r>")', async () => {
      const { writeAndRead, connector } = await connectedConnector();
      writeAndRead.mockResolvedValueOnce(Buffer.from('NO DATA\r>'));

      await expect(connector.send(Buffer.from([0x22, 0x00, 0x93]))).rejects.toBeInstanceOf(Elm327Error);
    });

    it('rejects with ConnectionError when send() is called before connect(), and pipe.writeAndRead is never called', async () => {
      const { writeAndRead, pipe } = buildMockPipe();
      const connector = new Elm327DeviceConnector(pipe, DEFAULT_ELM327_OPTIONS);

      await expect(connector.send(Buffer.from([0x22, 0x00, 0x93]))).rejects.toBeInstanceOf(ConnectionError);
      expect(writeAndRead).not.toHaveBeenCalled();
    });
  });

  describe('connection state (§6.2)', () => {
    it('isConnected() is false before connect(), true after connect(), false after disconnect()', async () => {
      const { writeAndRead, pipe } = buildMockPipe();
      writeAndRead.mockResolvedValue(Buffer.from('OK\r>'));
      const connector = new Elm327DeviceConnector(pipe, DEFAULT_ELM327_OPTIONS);

      expect(connector.isConnected()).toBe(false);

      await connector.connect('AA:BB');
      expect(connector.isConnected()).toBe(true);

      await connector.disconnect();
      expect(connector.isConnected()).toBe(false);
    });

    it('disconnect() calls pipe.close() exactly once', async () => {
      const { writeAndRead, close, pipe } = buildMockPipe();
      writeAndRead.mockResolvedValue(Buffer.from('OK\r>'));
      const connector = new Elm327DeviceConnector(pipe, DEFAULT_ELM327_OPTIONS);
      await connector.connect('AA:BB');

      await connector.disconnect();

      expect(close).toHaveBeenCalledTimes(1);
    });

    it('disconnect() is idempotent: calling it twice does not throw', async () => {
      const { writeAndRead, close, pipe } = buildMockPipe();
      writeAndRead.mockResolvedValue(Buffer.from('OK\r>'));
      const connector = new Elm327DeviceConnector(pipe, DEFAULT_ELM327_OPTIONS);
      await connector.connect('AA:BB');

      await connector.disconnect();
      await expect(connector.disconnect()).resolves.toBeUndefined();
      expect(close).toHaveBeenCalledTimes(2);
      expect(connector.isConnected()).toBe(false);
    });
  });
});
