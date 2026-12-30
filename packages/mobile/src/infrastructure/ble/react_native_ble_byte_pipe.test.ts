import { ConnectionError } from '@/core/exceptions/connection_error';
import { TimeoutError } from '@/core/exceptions/timeout_error';

/**
 * react-native-ble-plx has no module-level EventEmitter (unlike
 * @stoprocent/noble in the backend suite), so there is nothing to mock at
 * the module level beyond making the import resolve. BleManager is injected
 * via the pipe's constructor (contract §5, §8 risk #1/#2) — every test
 * builds its own fake manager/device, no singleton to reset between tests.
 *
 * SPEC pos-0024 (real Vgate fix): the pipe no longer requires fixed UUIDs - it auto-
 * discovers the notify (RX) and write (TX) characteristic by capability. The
 * characteristic fakes carry flags `isNotifiable`/`isWritableWithResponse`/etc.
 */
jest.mock('react-native-ble-plx', () => ({}));
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn()
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
import type { BleManager } from 'react-native-ble-plx';
import {
  connectFailureMessage,
  ReactNativeBleBytePipe,
  ReactNativeBleBytePipeOptions,
  uuidMatches
} from '@/infrastructure/ble/react_native_ble_byte_pipe';

const OPTIONS: ReactNativeBleBytePipeOptions = {
  connectTimeoutMs: 1000,
  writeTimeoutMs: 1000
};

// Default profile of the fakes: FFF0 with FFF1 (notify) / FFF2 (write-with-response).
const SERVICE = '0000fff0-0000-1000-8000-00805f9b34fb';
const RX = '0000fff1-0000-1000-8000-00805f9b34fb';
const TX = '0000fff2-0000-1000-8000-00805f9b34fb';

const ADDRESS = 'AA:BB:CC:DD:EE:FF';

type NotifyListener = (error: unknown, characteristic: { value: string } | null) => void;

interface FakeChar {
  uuid: string;
  isNotifiable?: boolean;
  isIndicatable?: boolean;
  isWritableWithResponse?: boolean;
  isWritableWithoutResponse?: boolean;
}

interface FakeServiceSpec {
  uuid: string;
  characteristics: FakeChar[];
}

/** Standard two-characteristic FFF0 profile (the most common case). */
function defaultProfile(): FakeServiceSpec[] {
  return [
    {
      uuid: SERVICE,
      characteristics: [
        { uuid: RX, isNotifiable: true },
        { uuid: TX, isWritableWithResponse: true }
      ]
    }
  ];
}

function buildFakeDevice(id: string, profile: FakeServiceSpec[] = defaultProfile()) {
  const notifyListeners: NotifyListener[] = [];
  const charsByService = new Map(profile.map((s) => [normalize(s.uuid), s.characteristics]));

  const device: {
    id: string;
    discoverAllServicesAndCharacteristics: jest.Mock;
    services: jest.Mock;
    characteristicsForService: jest.Mock;
    monitorCharacteristicForService: jest.Mock;
    writeCharacteristicWithResponseForService: jest.Mock;
    writeCharacteristicWithoutResponseForService: jest.Mock;
  } = {
    id,
    discoverAllServicesAndCharacteristics: jest.fn(),
    services: jest.fn().mockResolvedValue(profile.map((s) => ({ uuid: s.uuid }))),
    characteristicsForService: jest.fn((svc: string) => Promise.resolve(charsByService.get(normalize(svc)) ?? [])),
    monitorCharacteristicForService: jest.fn((_svc: string, _ch: string, listener: NotifyListener) => {
      notifyListeners.push(listener);
      return { remove: jest.fn() };
    }),
    writeCharacteristicWithResponseForService: jest.fn().mockResolvedValue(undefined),
    writeCharacteristicWithoutResponseForService: jest.fn().mockResolvedValue(undefined)
  };
  device.discoverAllServicesAndCharacteristics.mockResolvedValue(device);

  return { device, notifyListeners };
}

function normalize(uuid: string): string {
  return uuid.replace(/-/g, '').toLowerCase();
}

function buildFakeManager() {
  const disconnectHandlers = new Map<string, () => void>();
  const connectToDevice = jest.fn();
  const cancelDeviceConnection = jest.fn().mockResolvedValue(undefined);
  const onDeviceDisconnected = jest.fn((id: string, cb: () => void) => {
    disconnectHandlers.set(id, cb);
    return { remove: jest.fn() };
  });
  const manager = { connectToDevice, cancelDeviceConnection, onDeviceDisconnected } as unknown as BleManager;
  return { manager, connectToDevice, cancelDeviceConnection, onDeviceDisconnected, disconnectHandlers };
}

/** Flush the microtask queue enough ticks for chained awaits to settle. */
async function flushMicrotasks(times = 4): Promise<void> {
  for (let i = 0; i < times; i++) {
    await Promise.resolve();
  }
}

/** Opens a pipe against a happy-path fake manager/device pair. */
async function openedPipe(profile?: FakeServiceSpec[], options: ReactNativeBleBytePipeOptions = OPTIONS) {
  const managerParts = buildFakeManager();
  const { device, notifyListeners } = buildFakeDevice(ADDRESS, profile);
  managerParts.connectToDevice.mockResolvedValue(device);

  const pipe = new ReactNativeBleBytePipe(managerParts.manager, options);
  await pipe.open(ADDRESS);

  const emitNotify = (chunk: Buffer) => {
    const listener = notifyListeners[notifyListeners.length - 1];
    listener(null, { value: chunk.toString('base64') });
  };

  return { pipe, device, emitNotify, notifyListeners, ...managerParts };
}

describe('ReactNativeBleBytePipe (SPEC 0024)', () => {
  describe('uuidMatches() (§5.1)', () => {
    it('matches short-form UUIDs against their 128-bit long form bidirectionally', () => {
      expect(uuidMatches('0000fff0-0000-1000-8000-00805f9b34fb', 'fff0')).toBe(true);
      expect(uuidMatches('fff0', '0000fff0-0000-1000-8000-00805f9b34fb')).toBe(true);
    });

    it('is case-insensitive and dash-insensitive', () => {
      expect(uuidMatches('0000FFF0-0000-1000-8000-00805F9B34FB', '0000fff000001000800000805f9b34fb')).toBe(true);
    });

    it('does not match unrelated UUIDs', () => {
      expect(uuidMatches('0000fff1-0000-1000-8000-00805f9b34fb', 'fff0')).toBe(false);
    });
  });

  describe('open() (CA1)', () => {
    it('connects by address, discovers services/characteristics, subscribes to notify, and marks isOpen() true', async () => {
      const { manager, connectToDevice } = buildFakeManager();
      const { device } = buildFakeDevice(ADDRESS);
      connectToDevice.mockResolvedValue(device);
      const pipe = new ReactNativeBleBytePipe(manager, OPTIONS);

      await pipe.open(ADDRESS);

      expect(connectToDevice).toHaveBeenCalledWith(ADDRESS, { timeout: OPTIONS.connectTimeoutMs });
      expect(device.discoverAllServicesAndCharacteristics).toHaveBeenCalledTimes(1);
      expect(device.monitorCharacteristicForService).toHaveBeenCalledWith(SERVICE, RX, expect.any(Function));
      expect(pipe.isOpen()).toBe(true);
    });

    it('rejects with ConnectionError when connectToDevice rejects (link/timeout failure), leaving isOpen() false', async () => {
      const { manager, connectToDevice } = buildFakeManager();
      connectToDevice.mockRejectedValue(new Error('native connect timeout'));
      const pipe = new ReactNativeBleBytePipe(manager, OPTIONS);

      let caught: unknown;
      try {
        await pipe.open(ADDRESS);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(ConnectionError);
      // Failed instantly: the message names the native cause, not a timeout that never elapsed.
      expect((caught as Error).message).toContain('(native connect timeout)');
      expect((caught as Error).message).not.toContain(`tras ${OPTIONS.connectTimeoutMs}ms`);
      expect(pipe.isOpen()).toBe(false);
    });

    it('connectFailureMessage reports a timeout only when the wait used up the timeout', () => {
      expect(connectFailureMessage(ADDRESS, 10_000, 10_000, new Error('x'))).toBe(
        `No se pudo conectar al dispositivo BLE ${ADDRESS} tras 10000ms.`
      );
      expect(connectFailureMessage(ADDRESS, 13, 10_000, new Error('Device is not connectable'))).toBe(
        `No se pudo conectar al dispositivo BLE ${ADDRESS}: falló a los 13ms (Device is not connectable). ¿Está el adaptador encendido y cerca?`
      );
      expect(connectFailureMessage(ADDRESS, 845, 10_000, 'raw')).not.toContain('(');
    });

    it('rejects and cancels the connection when no service has a notify+write pair', async () => {
      const { manager, connectToDevice, cancelDeviceConnection } = buildFakeManager();
      // Only a generic service without notify/write characteristics (e.g. Device Info).
      const { device } = buildFakeDevice(ADDRESS, [
        { uuid: '0000180a-0000-1000-8000-00805f9b34fb', characteristics: [{ uuid: '00002a29-0000-1000-8000-00805f9b34fb' }] }
      ]);
      connectToDevice.mockResolvedValue(device);
      const pipe = new ReactNativeBleBytePipe(manager, OPTIONS);

      let caught: unknown;
      try {
        await pipe.open(ADDRESS);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(ConnectionError);
      expect((caught as Error).message).toContain('No se encontró un canal serie BLE');
      expect(cancelDeviceConnection).toHaveBeenCalledWith(device.id);
      expect(pipe.isOpen()).toBe(false);
    });

    it.each(['discoverAllServicesAndCharacteristics', 'services', 'characteristicsForService', 'monitorCharacteristicForService'] as const)(
      'releases the link when %s fails after connecting, keeps the original error and can be opened again',
      async (step) => {
        const { manager, connectToDevice, cancelDeviceConnection } = buildFakeManager();
        const { device } = buildFakeDevice(ADDRESS);
        const failure = new Error('GATT 133');
        const works = device[step].getMockImplementation();
        device[step].mockImplementation(() => {
          if (step === 'monitorCharacteristicForService') throw failure;
          return Promise.reject(failure);
        });
        connectToDevice.mockResolvedValue(device);
        const pipe = new ReactNativeBleBytePipe(manager, OPTIONS);

        await expect(pipe.open(ADDRESS)).rejects.toBe(failure);
        expect(cancelDeviceConnection.mock.calls).toEqual([[ADDRESS]]);
        expect(pipe.isOpen()).toBe(false);

        device[step].mockImplementation(works);
        await pipe.open(ADDRESS);
        expect(pipe.isOpen()).toBe(true);
      }
    );

    it('rejects when a service has notify but no writable characteristic', async () => {
      const { manager, connectToDevice } = buildFakeManager();
      const { device } = buildFakeDevice(ADDRESS, [
        { uuid: SERVICE, characteristics: [{ uuid: RX, isNotifiable: true }] } // no write
      ]);
      connectToDevice.mockResolvedValue(device);
      const pipe = new ReactNativeBleBytePipe(manager, OPTIONS);

      await expect(pipe.open(ADDRESS)).rejects.toBeInstanceOf(ConnectionError);
      expect(pipe.isOpen()).toBe(false);
    });

    describe('profile auto-discovery (works with any Vgate firmware)', () => {
      it('discovers the 18F0/2AF0/2AF1 profile without configured UUIDs', async () => {
        const profile: FakeServiceSpec[] = [
          {
            uuid: '000018f0-0000-1000-8000-00805f9b34fb',
            characteristics: [
              { uuid: '00002af0-0000-1000-8000-00805f9b34fb', isNotifiable: true },
              { uuid: '00002af1-0000-1000-8000-00805f9b34fb', isWritableWithResponse: true }
            ]
          }
        ];
        const { device } = await openedPipe(profile);

        expect(device.monitorCharacteristicForService).toHaveBeenCalledWith(
          '000018f0-0000-1000-8000-00805f9b34fb',
          '00002af0-0000-1000-8000-00805f9b34fb',
          expect.any(Function)
        );
      });

      it('supports the single-characteristic FFE0/FFE1 profile (rx === tx, write without response)', async () => {
        const profile: FakeServiceSpec[] = [
          {
            uuid: '0000ffe0-0000-1000-8000-00805f9b34fb',
            characteristics: [
              {
                uuid: '0000ffe1-0000-1000-8000-00805f9b34fb',
                isNotifiable: true,
                isWritableWithoutResponse: true
              }
            ]
          }
        ];
        const { pipe, device, emitNotify } = await openedPipe(profile);

        const resultPromise = pipe.writeAndRead(Buffer.from('ATZ\r', 'ascii'));
        // The same FFE1 characteristic is notify AND write, without response.
        expect(device.writeCharacteristicWithoutResponseForService).toHaveBeenCalledWith(
          '0000ffe0-0000-1000-8000-00805f9b34fb',
          '0000ffe1-0000-1000-8000-00805f9b34fb',
          Buffer.from('ATZ\r', 'ascii').toString('base64')
        );
        expect(device.writeCharacteristicWithResponseForService).not.toHaveBeenCalled();

        emitNotify(Buffer.from('OK\r>', 'ascii'));
        await expect(resultPromise).resolves.toBeDefined();
      });

      it('prefers the known OBD service when there are several notify+write candidates', async () => {
        const profile: FakeServiceSpec[] = [
          {
            uuid: '0000abcd-0000-1000-8000-00805f9b34fb', // generic, appears first
            characteristics: [
              { uuid: '0000abc1-0000-1000-8000-00805f9b34fb', isNotifiable: true },
              { uuid: '0000abc2-0000-1000-8000-00805f9b34fb', isWritableWithResponse: true }
            ]
          },
          {
            uuid: SERVICE, // known FFF0, must win despite coming later
            characteristics: [
              { uuid: RX, isNotifiable: true },
              { uuid: TX, isWritableWithResponse: true }
            ]
          }
        ];
        const { device } = await openedPipe(profile);

        expect(device.monitorCharacteristicForService).toHaveBeenCalledWith(SERVICE, RX, expect.any(Function));
      });
    });

    it('marks isOpen() false when the manager reports a disconnect for the connected device', async () => {
      const { pipe, onDeviceDisconnected } = await openedPipe();

      const disconnectHandler = onDeviceDisconnected.mock.calls[0]?.[1] as (() => void) | undefined;
      expect(typeof disconnectHandler).toBe('function');

      disconnectHandler?.();
      expect(pipe.isOpen()).toBe(false);
    });
  });

  describe('link drop (audit C2)', () => {
    it('immediately rejects the in-flight writeAndRead with ConnectionError and notifies the listeners', async () => {
      const { pipe, onDeviceDisconnected } = await openedPipe();
      const listener = jest.fn();
      pipe.onDisconnected(listener);

      const pending = pipe.writeAndRead(Buffer.from('010C\r', 'ascii'));
      const disconnectHandler = onDeviceDisconnected.mock.calls[0]?.[1] as ((e: unknown) => void) | undefined;
      disconnectHandler?.(new Error('GATT 8'));

      await expect(pending).rejects.toBeInstanceOf(ConnectionError);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener.mock.calls[0][0]).toBeInstanceOf(ConnectionError);
      expect(pipe.isOpen()).toBe(false);
    });

    it('a requested close() does not notify as a drop', async () => {
      const { pipe } = await openedPipe();
      const listener = jest.fn();
      pipe.onDisconnected(listener);
      await pipe.close();
      expect(listener).not.toHaveBeenCalled();
    });

    it('unsubscribing the listener works', async () => {
      const { pipe, onDeviceDisconnected } = await openedPipe();
      const listener = jest.fn();
      const off = pipe.onDisconnected(listener);
      off();
      (onDeviceDisconnected.mock.calls[0]?.[1] as () => void)();
      expect(listener).not.toHaveBeenCalled();
    });

    it('accepts a per-request timeout (slow ATZ, P1-3)', async () => {
      jest.useFakeTimers();
      try {
        const { pipe } = await openedPipe();
        const pending = pipe.writeAndRead(Buffer.from('ATZ\r', 'ascii'), OPTIONS.writeTimeoutMs * 3);
        jest.advanceTimersByTime(OPTIONS.writeTimeoutMs + 1);
        let settled = false;
        pending.catch(() => undefined).finally(() => (settled = true));
        await flushMicrotasks();
        expect(settled).toBe(false);
        jest.advanceTimersByTime(OPTIONS.writeTimeoutMs * 2);
        await expect(pending).rejects.toBeInstanceOf(TimeoutError);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('writeAndRead() (CA2, CA3)', () => {
    it('writes the request as base64 via writeCharacteristicWithResponseForService and resolves with the decoded accumulated buffer', async () => {
      const { pipe, device, emitNotify } = await openedPipe();

      const resultPromise = pipe.writeAndRead(Buffer.from('220093\r', 'ascii'));

      expect(device.writeCharacteristicWithResponseForService).toHaveBeenCalledWith(
        SERVICE,
        TX,
        Buffer.from('220093\r', 'ascii').toString('base64')
      );

      emitNotify(Buffer.from('62 00 93 18\r>', 'ascii'));
      const result = await resultPromise;

      expect(result.toString('ascii')).toBe('62 00 93 18\r>');
    });

    it('accumulates 3 fragmented notify chunks (small-MTU simulation) and resolves only once the buffer contains the ELM327 prompt byte 0x3E, never before', async () => {
      const { pipe, emitNotify } = await openedPipe();
      let resolved = false;
      const resultPromise = pipe.writeAndRead(Buffer.from('220093\r', 'ascii')).then((value) => {
        resolved = true;
        return value;
      });

      emitNotify(Buffer.from('62 00', 'ascii'));
      await flushMicrotasks();
      expect(resolved).toBe(false);

      emitNotify(Buffer.from(' 93 18\r', 'ascii'));
      await flushMicrotasks();
      expect(resolved).toBe(false);

      emitNotify(Buffer.from('>', 'ascii'));
      const result = await resultPromise;

      expect(resolved).toBe(true);
      expect(result.toString('ascii')).toBe('62 00 93 18\r>');
    });

    it('rejects with TimeoutError when no notify data arrives within writeTimeoutMs, and leaves the pipe usable for a subsequent call', async () => {
      jest.useFakeTimers();
      try {
        const { pipe, emitNotify } = await openedPipe(undefined, { ...OPTIONS, writeTimeoutMs: 50 });

        const resultPromise = pipe.writeAndRead(Buffer.from('220093\r', 'ascii'));
        const assertion = expect(resultPromise).rejects.toBeInstanceOf(TimeoutError);
        await jest.advanceTimersByTimeAsync(50);
        await assertion;

        expect(pipe.isOpen()).toBe(true);

        const retryPromise = pipe.writeAndRead(Buffer.from('220093\r', 'ascii'));
        emitNotify(Buffer.from('62 00 93 18\r>', 'ascii'));
        const retryResult = await retryPromise;

        expect(retryResult.toString('ascii')).toBe('62 00 93 18\r>');
      } finally {
        jest.useRealTimers();
      }
    });

    it('rejects with ConnectionError when called before open()', async () => {
      const { manager } = buildFakeManager();
      const pipe = new ReactNativeBleBytePipe(manager, OPTIONS);

      await expect(pipe.writeAndRead(Buffer.from([0x01]))).rejects.toBeInstanceOf(ConnectionError);
    });

    it('rejects with ConnectionError when the underlying write call fails', async () => {
      const { pipe, device } = await openedPipe();
      device.writeCharacteristicWithResponseForService.mockRejectedValueOnce(new Error('gatt write failed'));

      await expect(pipe.writeAndRead(Buffer.from('220093\r', 'ascii'))).rejects.toBeInstanceOf(ConnectionError);
    });
  });

  describe('close() (CA4)', () => {
    it('close() before open() resolves without throwing', async () => {
      const { manager } = buildFakeManager();
      const pipe = new ReactNativeBleBytePipe(manager, OPTIONS);

      await expect(pipe.close()).resolves.toBeUndefined();
    });

    it('removes the notify subscription, cancels the connection, and is idempotent when called twice', async () => {
      const { pipe, device, cancelDeviceConnection } = await openedPipe();
      const notifySubscription = device.monitorCharacteristicForService.mock.results[0]?.value as {
        remove: jest.Mock;
      };

      await pipe.close();

      expect(notifySubscription.remove).toHaveBeenCalledTimes(1);
      expect(cancelDeviceConnection).toHaveBeenCalledWith(device.id);
      expect(cancelDeviceConnection).toHaveBeenCalledTimes(1);
      expect(pipe.isOpen()).toBe(false);

      await expect(pipe.close()).resolves.toBeUndefined();

      expect(notifySubscription.remove).toHaveBeenCalledTimes(1); // not called again
      expect(cancelDeviceConnection).toHaveBeenCalledTimes(1); // not called again
    });
  });

  describe('drain() (SPEC 0037 - RF1/RF2, clears leftover ELM327 output on reconnect)', () => {
    const QUIET_MS = 60;
    const MAX_MS = 500;

    it('discards incoming chunks and resolves after quietMs of silence, without contaminating a later writeAndRead', async () => {
      jest.useFakeTimers();
      try {
        const { pipe, emitNotify } = await openedPipe();

        const drainPromise = pipe.drain(QUIET_MS, MAX_MS);
        // Leftover output from the previous session, arrives while draining.
        emitNotify(Buffer.from('OK\r>', 'ascii'));
        await jest.advanceTimersByTimeAsync(QUIET_MS);
        await drainPromise;

        // The next real writeAndRead must only see ITS own response,
        // not the 'OK' discarded during the drain.
        const resultPromise = pipe.writeAndRead(Buffer.from('ATZ\r', 'ascii'));
        emitNotify(Buffer.from('ELM327 v2.1\r>', 'ascii'));
        const result = await resultPromise;

        expect(result.toString('ascii')).toBe('ELM327 v2.1\r>');
      } finally {
        jest.useRealTimers();
      }
    });

    it('resolves on reaching the maxMs cap when continuous chunks arrive that never leave a quiet gap', async () => {
      jest.useFakeTimers();
      try {
        const { pipe, emitNotify } = await openedPipe();

        const drainPromise = pipe.drain(QUIET_MS, MAX_MS);
        let resolved = false;
        void drainPromise.then(() => {
          resolved = true;
        });

        // Emits a chunk every 40ms (< quietMs) so the quiet period is never reached.
        for (let elapsed = 0; elapsed < MAX_MS; elapsed += 40) {
          emitNotify(Buffer.from('OK\r>', 'ascii'));
          await jest.advanceTimersByTimeAsync(40);
        }

        await drainPromise;
        expect(resolved).toBe(true);
      } finally {
        jest.useRealTimers();
      }
    });

    it('is a no-op if the pipe is not open: resolves without throwing or touching state', async () => {
      const { manager } = buildFakeManager();
      const pipe = new ReactNativeBleBytePipe(manager, OPTIONS);

      await expect(pipe.drain(QUIET_MS, MAX_MS)).resolves.toBeUndefined();
      expect(pipe.isOpen()).toBe(false);
    });
  });
});
