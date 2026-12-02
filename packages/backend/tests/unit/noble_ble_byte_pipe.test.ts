import { EventEmitter } from 'events';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { TimeoutError } from '@/core/exceptions/timeout_error';

jest.mock('@stoprocent/noble', () => {
  const mockNoble = new (require('events').EventEmitter)();
  mockNoble.waitForPoweredOnAsync = jest.fn().mockResolvedValue(undefined);
  mockNoble.startScanningAsync = jest.fn().mockResolvedValue(undefined);
  mockNoble.stopScanningAsync = jest.fn().mockResolvedValue(undefined);
  return { __esModule: true, default: mockNoble };
});

// eslint-disable-next-line @typescript-eslint/no-var-requires
import noble from '@stoprocent/noble';
import { NobleBleBytePipe, NobleBleBytePipeOptions } from '@/infrastructure/ble/noble_ble_byte_pipe';

const OPTIONS: NobleBleBytePipeOptions = {
  serviceUuid: '0000fff0-0000-1000-8000-00805f9b34fb',
  rxCharacteristicUuid: '0000fff1-0000-1000-8000-00805f9b34fb',
  txCharacteristicUuid: '0000fff2-0000-1000-8000-00805f9b34fb',
  scanTimeoutMs: 1000,
  writeTimeoutMs: 1000
};

const ADDRESS = 'AA:BB:CC:DD:EE:FF';

function buildFakePeripheral(address: string) {
  const rxChar = {
    uuid: '0000fff1000010008000-00805f9b34fb'.replace(/-/g, ''),
    on: jest.fn(),
    subscribeAsync: jest.fn().mockResolvedValue(undefined),
    unsubscribeAsync: jest.fn().mockResolvedValue(undefined)
  };
  const txChar = {
    uuid: '0000fff2000010008000-00805f9b34fb'.replace(/-/g, ''),
    writeAsync: jest.fn().mockResolvedValue(undefined)
  };
  const service = {
    discoverCharacteristicsAsync: jest.fn().mockResolvedValue([rxChar, txChar])
  };
  const peripheral = {
    address,
    connectAsync: jest.fn().mockResolvedValue(undefined),
    disconnectAsync: jest.fn().mockResolvedValue(undefined),
    discoverServicesAsync: jest.fn().mockResolvedValue([service]),
    once: jest.fn()
  };
  return { peripheral, service, rxChar, txChar };
}

/** Flush the microtask queue enough ticks for chained awaits to settle. */
async function flush(times = 4): Promise<void> {
  for (let i = 0; i < times; i++) {
    await Promise.resolve();
  }
}

describe('NobleBleBytePipe (SPEC 0011, hardware session)', () => {
  afterEach(() => {
    (noble as unknown as EventEmitter).removeAllListeners('discover');
    jest.clearAllMocks();
  });

  describe('open()', () => {
    it('scans by address, connects, discovers the service + rx/tx characteristics, and subscribes to notify', async () => {
      const pipe = new NobleBleBytePipe(OPTIONS);
      const { peripheral, rxChar } = buildFakePeripheral(ADDRESS);

      const openPromise = pipe.open(ADDRESS);
      await flush();
      (noble as unknown as EventEmitter).emit('discover', peripheral);
      await openPromise;

      expect(peripheral.connectAsync).toHaveBeenCalledTimes(1);
      expect(peripheral.discoverServicesAsync).toHaveBeenCalledWith([normalize(OPTIONS.serviceUuid)]);
      expect(rxChar.subscribeAsync).toHaveBeenCalledTimes(1);
      expect(pipe.isOpen()).toBe(true);
    });

    it('ignores peripherals whose address does not match, and connects only once the target address is discovered', async () => {
      const pipe = new NobleBleBytePipe(OPTIONS);
      const { peripheral: other } = buildFakePeripheral('11:22:33:44:55:66');
      const { peripheral: target } = buildFakePeripheral(ADDRESS);

      const openPromise = pipe.open(ADDRESS);
      await flush();
      (noble as unknown as EventEmitter).emit('discover', other);
      await flush();
      expect(other.connectAsync).not.toHaveBeenCalled();

      (noble as unknown as EventEmitter).emit('discover', target);
      await openPromise;

      expect(target.connectAsync).toHaveBeenCalledTimes(1);
      expect(pipe.isOpen()).toBe(true);
    });

    it('rejects with ConnectionError when the service is not found on the peripheral', async () => {
      const pipe = new NobleBleBytePipe(OPTIONS);
      const { peripheral } = buildFakePeripheral(ADDRESS);
      (peripheral.discoverServicesAsync as jest.Mock).mockResolvedValue([]);

      const openPromise = pipe.open(ADDRESS);
      await flush();
      (noble as unknown as EventEmitter).emit('discover', peripheral);

      await expect(openPromise).rejects.toBeInstanceOf(ConnectionError);
      expect(pipe.isOpen()).toBe(false);
    });

    it('rejects with ConnectionError when the scan times out without finding the address', async () => {
      jest.useFakeTimers();
      try {
        const pipe = new NobleBleBytePipe({ ...OPTIONS, scanTimeoutMs: 50 });
        const openPromise = pipe.open(ADDRESS);
        // let waitForPoweredOnAsync's mocked promise settle before advancing timers
        await Promise.resolve();
        // attach the rejection assertion BEFORE advancing timers, so the
        // rejection that fires during advanceTimersByTimeAsync always has a
        // handler (otherwise Node reports it as an unhandled rejection).
        const assertion = expect(openPromise).rejects.toBeInstanceOf(ConnectionError);
        await jest.advanceTimersByTimeAsync(50);
        await assertion;
      } finally {
        jest.useRealTimers();
      }
    });

    it('marks isOpen() false when the peripheral emits a disconnect event', async () => {
      const pipe = new NobleBleBytePipe(OPTIONS);
      const { peripheral } = buildFakePeripheral(ADDRESS);

      const openPromise = pipe.open(ADDRESS);
      await flush();
      (noble as unknown as EventEmitter).emit('discover', peripheral);
      await openPromise;

      const disconnectHandler = (peripheral.once as jest.Mock).mock.calls.find(
        (call) => call[0] === 'disconnect'
      )?.[1];
      expect(typeof disconnectHandler).toBe('function');

      disconnectHandler();
      expect(pipe.isOpen()).toBe(false);
    });
  });

  describe('writeAndRead()', () => {
    async function openedPipe() {
      const pipe = new NobleBleBytePipe(OPTIONS);
      const parts = buildFakePeripheral(ADDRESS);
      const openPromise = pipe.open(ADDRESS);
      await flush();
      (noble as unknown as EventEmitter).emit('discover', parts.peripheral);
      await openPromise;
      const onData = (parts.rxChar.on as jest.Mock).mock.calls.find((call) => call[0] === 'data')?.[1];
      return { pipe, ...parts, emitNotify: (chunk: Buffer) => onData(chunk) };
    }

    it('writes the request via the tx characteristic and resolves once notify data includes the ELM327 prompt', async () => {
      const { pipe, txChar, emitNotify } = await openedPipe();

      const resultPromise = pipe.writeAndRead(Buffer.from('220093\r', 'ascii'));
      expect(txChar.writeAsync).toHaveBeenCalledWith(Buffer.from('220093\r', 'ascii'), true);

      emitNotify(Buffer.from('62 00 93 18\r>', 'ascii'));
      const result = await resultPromise;

      expect(result.toString('ascii')).toBe('62 00 93 18\r>');
    });

    it('accumulates multiple notify chunks until the terminator byte arrives', async () => {
      const { pipe, emitNotify } = await openedPipe();

      const resultPromise = pipe.writeAndRead(Buffer.from('220093\r', 'ascii'));
      emitNotify(Buffer.from('62 00', 'ascii'));
      emitNotify(Buffer.from(' 93 18\r>', 'ascii'));

      const result = await resultPromise;
      expect(result.toString('ascii')).toBe('62 00 93 18\r>');
    });

    it('rejects with TimeoutError when no notify data arrives within writeTimeoutMs', async () => {
      jest.useFakeTimers();
      try {
        const pipe = new NobleBleBytePipe({ ...OPTIONS, writeTimeoutMs: 50 });
        const parts = buildFakePeripheral(ADDRESS);
        const openPromise = pipe.open(ADDRESS);
        await Promise.resolve();
        (noble as unknown as EventEmitter).emit('discover', parts.peripheral);
        await openPromise;

        const resultPromise = pipe.writeAndRead(Buffer.from('220093\r', 'ascii'));
        const assertion = expect(resultPromise).rejects.toBeInstanceOf(TimeoutError);
        await jest.advanceTimersByTimeAsync(50);
        await assertion;
      } finally {
        jest.useRealTimers();
      }
    });

    it('rejects with ConnectionError when called before open()', async () => {
      const pipe = new NobleBleBytePipe(OPTIONS);

      await expect(pipe.writeAndRead(Buffer.from([0x01]))).rejects.toBeInstanceOf(ConnectionError);
    });
  });

  describe('close()', () => {
    it('unsubscribes and disconnects, and is idempotent', async () => {
      const pipe = new NobleBleBytePipe(OPTIONS);
      const { peripheral, rxChar } = buildFakePeripheral(ADDRESS);
      const openPromise = pipe.open(ADDRESS);
      await flush();
      (noble as unknown as EventEmitter).emit('discover', peripheral);
      await openPromise;

      await pipe.close();
      expect(rxChar.unsubscribeAsync).toHaveBeenCalledTimes(1);
      expect(peripheral.disconnectAsync).toHaveBeenCalledTimes(1);
      expect(pipe.isOpen()).toBe(false);

      await expect(pipe.close()).resolves.toBeUndefined();
      expect(rxChar.unsubscribeAsync).toHaveBeenCalledTimes(1); // not called again
    });

    it('close() before open() resolves without throwing', async () => {
      const pipe = new NobleBleBytePipe(OPTIONS);
      await expect(pipe.close()).resolves.toBeUndefined();
    });
  });
});

function normalize(uuid: string): string {
  return uuid.replace(/-/g, '').toLowerCase();
}
