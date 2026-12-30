import { BleManager, Device, Subscription, Characteristic } from 'react-native-ble-plx';
import { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import { ELM327_PROMPT_BYTE } from '@/infrastructure/ble/elm327_codec';
import { logInfo, logWarn } from '@/lib/logger';

/**
 * Configuration for the React Native BLE transport (SPEC 0024). El perfil GATT
 * (service + RX/TX characteristics) is NO longer hardcoded: it is auto-discovered on
 * connect (see `resolveChannel`). An ELM327-BLE varies its profile by
 * firmware/batch (FFF0/FFF1/FFF2, FFE0/FFE1 in a single characteristic,
 * 18F0/2AF0/2AF1, Nordic UART...); requiring a fixed UUID made the connection
 * succeed but be useless ("characteristics not found"). Only the
 * timeouts remain as configuration.
 */
export interface ReactNativeBleBytePipeOptions {
  connectTimeoutMs: number; // -> connectToDevice(id, { timeout: connectTimeoutMs })
  writeTimeoutMs: number; // cut-off for writeAndRead if the terminator never arrives
}

/** Serial channel resolved on the connected device (auto-discovered). */
interface ResolvedChannel {
  serviceUuid: string;
  /** Notify/indicate characteristic: bytes from the ECU → app. */
  rxUuid: string;
  /** Write characteristic: bytes app → ECU. May be the SAME as rx (FFE0/FFE1 profile). */
  txUuid: string;
  /** true if the write characteristic supports write-with-response; false → without response. */
  txWithResponse: boolean;
}

/**
 * Known OBD serial service UUIDs, in order of preference. When the
 * device exposes more than one service with a notify+write characteristic, the
 * first of this list is chosen over a generic one. Not a requirement: if the
 * adapter uses another service, it is still selected by capability.
 */
const KNOWN_OBD_SERVICES: readonly string[] = [
  'fff0', // Vgate iCar Pro v3+ / muchos ELM327 clones
  'ffe0', // Vgate iCar Pro (single FFE1 characteristic, notify+write)
  '18f0', // "IOS-Vlink" / OBDLink (2AF0 notify / 2AF1 write)
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e' // Nordic UART Service (vLinker)
];

/**
 * Concrete BleBytePipe over react-native-ble-plx (SPEC 0024). Standalone BLE
 * transport for the mobile app — no Node backend involved. Connects directly
 * by MAC/id, discovers services/characteristics, y AUTO-SELECTS the
 * notify (RX) and write (TX) characteristics by capability, instead of
 * requiring a fixed UUID. Accumulates notify chunks until the buffer contains the
 * ELM327 prompt terminator '>' (0x3E). At most one writeAndRead in
 * flight (ELM327 is strictly request/response).
 *
 * BleManager is injected by constructor (DIP + testability).
 */
export class ReactNativeBleBytePipe implements BleBytePipe {
  private device: Device | undefined;
  private channel: ResolvedChannel | undefined;
  private notifySubscription: Subscription | undefined;
  private disconnectSubscription: Subscription | undefined;
  private openFlag = false;
  private pendingChunk: ((chunk: Buffer) => void) | undefined;
  /** Rejects the in-flight writeAndRead when the link drops (C2). */
  private pendingReject: ((error: Error) => void) | undefined;
  private readonly disconnectListeners = new Set<(error: Error) => void>();

  constructor(
    private readonly manager: BleManager,
    private readonly options: ReactNativeBleBytePipeOptions
  ) {}

  isOpen(): boolean {
    return this.openFlag;
  }

  async open(address: string): Promise<void> {
    let device: Device;
    const startedAt = Date.now();
    try {
      device = await this.manager.connectToDevice(address, {
        timeout: this.options.connectTimeoutMs
      });
    } catch (error) {
      throw new ConnectionError(connectFailureMessage(address, Date.now() - startedAt, this.options.connectTimeoutMs, error), error);
    }

    try {
      await this.openChannel(device, address);
    } catch (error) {
      // The link is already up: without this nobody owns it (close() only acts on an open pipe).
      this.notifySubscription?.remove();
      this.disconnectSubscription?.remove();
      this.notifySubscription = undefined;
      this.disconnectSubscription = undefined;
      await this.manager.cancelDeviceConnection(device.id).catch(() => undefined);
      throw error;
    }
  }

  /** Serial channel over a connected device; marks the pipe open. */
  private async openChannel(device: Device, address: string): Promise<void> {
    await device.discoverAllServicesAndCharacteristics();

    const channel = await this.resolveChannel(device);
    if (!channel) {
      throw new ConnectionError(
        `No se encontró un canal serie BLE (característica notify + write) en ${address}. ` +
          `El dispositivo se conectó pero su perfil GATT no es un ELM327-BLE reconocible.`
      );
    }
    logInfo('ble_pipe', 'resolved BLE serial channel', {
      service: channel.serviceUuid,
      rx: channel.rxUuid,
      tx: channel.txUuid,
      txWithResponse: channel.txWithResponse
    });

    this.notifySubscription = device.monitorCharacteristicForService(
      channel.serviceUuid,
      channel.rxUuid,
      (error, characteristic) => {
        if (error || !characteristic?.value) return; // notify-channel errors ignored (noble parity)
        this.pendingChunk?.(Buffer.from(characteristic.value, 'base64'));
      }
    );

    this.disconnectSubscription = this.manager.onDeviceDisconnected(device.id, (error) => {
      this.handleLinkLost(error);
    });

    this.device = device;
    this.channel = channel;
    this.openFlag = true;
  }

  onDisconnected(listener: (error: Error) => void): () => void {
    this.disconnectListeners.add(listener);
    return () => {
      this.disconnectListeners.delete(listener);
    };
  }

  /** C2: unrequested drop - rejects the in-flight request immediately (does not wait for the timeout) and notifies. */
  private handleLinkLost(cause: unknown): void {
    if (!this.openFlag) return;
    const address = this.device?.id;
    this.notifySubscription?.remove();
    this.disconnectSubscription?.remove();
    this.openFlag = false;
    this.device = undefined;
    this.channel = undefined;
    this.notifySubscription = undefined;
    this.disconnectSubscription = undefined;
    this.pendingChunk = undefined;
    const error = new ConnectionError(`Enlace BLE perdido con ${address ?? 'el adaptador'}.`, cause ?? undefined);
    logWarn('ble_pipe', 'BLE link lost', { address, cause: cause ? String(cause) : null, pending: this.pendingReject !== undefined });
    const reject = this.pendingReject;
    this.pendingReject = undefined;
    reject?.(error);
    for (const listener of [...this.disconnectListeners]) listener(error);
  }

  async close(): Promise<void> {
    if (!this.openFlag) return; // idempotent + close-before-open
    this.notifySubscription?.remove();
    this.disconnectSubscription?.remove();
    if (this.device) {
      await this.manager.cancelDeviceConnection(this.device.id).catch(() => undefined);
    }
    this.openFlag = false;
    this.device = undefined;
    this.channel = undefined;
    this.notifySubscription = undefined;
    this.disconnectSubscription = undefined;
    // Clear any pending writeAndRead() so its own setTimeout firing later
    // can't clobber a *different* writeAndRead() started after a reconnect
    // on this same pipe instance (Review finding, SPEC 0024).
    this.pendingChunk = undefined;
    this.pendingReject = undefined;
  }

  async drain(quietMs: number, maxMs: number): Promise<void> {
    if (!this.openFlag) return;
    await new Promise<void>((resolve) => {
      let quiet: ReturnType<typeof setTimeout>;
      const finish = (): void => {
        clearTimeout(quiet);
        clearTimeout(hardCap);
        this.pendingChunk = undefined;
        resolve();
      };
      const hardCap = setTimeout(finish, maxMs);
      const armQuiet = (): void => {
        quiet = setTimeout(finish, quietMs);
      };
      this.pendingChunk = () => {
        clearTimeout(quiet);
        armQuiet();
      }; // each discarded chunk restarts the quiet window
      armQuiet();
    });
  }

  async writeAndRead(data: Buffer, timeoutMs: number = this.options.writeTimeoutMs): Promise<Buffer> {
    if (!this.openFlag || !this.device || !this.channel) {
      throw new ConnectionError('ReactNativeBleBytePipe.writeAndRead() called before open().');
    }
    const device = this.device;
    const channel = this.channel;

    return new Promise<Buffer>((resolve, reject) => {
      let accumulated = Buffer.alloc(0);
      const timer = setTimeout(() => {
        this.pendingChunk = undefined;
        this.pendingReject = undefined;
        reject(new TimeoutError(timeoutMs, 'BLE writeAndRead'));
      }, timeoutMs);
      this.pendingReject = (error: Error) => {
        clearTimeout(timer);
        reject(error);
      };

      this.pendingChunk = (chunk: Buffer) => {
        accumulated = Buffer.concat([accumulated, chunk]);
        if (accumulated.includes(ELM327_PROMPT_BYTE)) {
          // 0x3E '>'
          clearTimeout(timer);
          this.pendingChunk = undefined;
          this.pendingReject = undefined;
          resolve(accumulated);
        }
      };

      // Picks the write method according to what the characteristic supports: the
      // single-characteristic profiles (FFE1) are usually write-without-response.
      const payload = data.toString('base64');
      const writePromise = channel.txWithResponse
        ? device.writeCharacteristicWithResponseForService(channel.serviceUuid, channel.txUuid, payload)
        : device.writeCharacteristicWithoutResponseForService(channel.serviceUuid, channel.txUuid, payload);

      writePromise.catch((error: unknown) => {
        clearTimeout(timer);
        this.pendingChunk = undefined;
        this.pendingReject = undefined;
        reject(new ConnectionError('BLE write failed.', error));
      });
    });
  }

  /**
   * Auto-discovers the serial channel: walks the services (known OBD ones
   * first) and picks the first with a notifiable (RX) characteristic and
   * a writable (TX) one. Both may be the SAME characteristic (FFE0/FFE1).
   * Returns undefined if no service offers that pair (not an ELM327-BLE).
   */
  private async resolveChannel(device: Device): Promise<ResolvedChannel | undefined> {
    const services = await device.services();
    const ordered = [...services].sort((a, b) => servicePriority(a.uuid) - servicePriority(b.uuid));

    for (const service of ordered) {
      const chars = await device.characteristicsForService(service.uuid);
      const rx = chars.find(isNotifyChar);
      const tx = chars.find(isWriteChar);
      if (rx && tx) {
        return {
          serviceUuid: service.uuid,
          rxUuid: rx.uuid,
          txUuid: tx.uuid,
          txWithResponse: tx.isWritableWithResponse === true
        };
      }
    }
    return undefined;
  }
}

/** Characteristic that can push data to the app (notify or indicate). */
function isNotifyChar(c: Characteristic): boolean {
  return c.isNotifiable === true || c.isIndicatable === true;
}

/** Characteristic the app can write to (with or without response). */
function isWriteChar(c: Characteristic): boolean {
  return c.isWritableWithResponse === true || c.isWritableWithoutResponse === true;
}

/** Preference index of a service (lower = earlier). Unknown ones go last. */
function servicePriority(uuid: string): number {
  const idx = KNOWN_OBD_SERVICES.findIndex((known) => uuidMatches(uuid, known));
  return idx === -1 ? KNOWN_OBD_SERVICES.length : idx;
}

/**
 * UUID matching (deterministic). react-native-ble-plx returns 128-bit UUIDs in
 * lowercase with dashes (`0000fff0-0000-1000-8000-00805f9b34fb`); a known UUID
 * may be short (`fff0`) or long. Normalize (strip dashes, lowercase) then
 * compare with bidirectional substring so the short form matches the 128-bit base.
 */
export function uuidMatches(candidate: string, target: string): boolean {
  const a = candidate.replace(/-/g, '').toLowerCase();
  const b = target.replace(/-/g, '').toLowerCase();
  return a === b || a.includes(b) || b.includes(a);
}

/**
 * Message for a failed BLE connect. Only a failure that took (almost) the whole timeout is
 * reported as a timeout; a fast failure (adapter off, out of range, link refused) names the
 * native cause instead of claiming a 10 s wait that never happened (bundle of 2026-12-06:
 * "tras 10000ms" after 13 ms).
 */
export function connectFailureMessage(address: string, elapsedMs: number, timeoutMs: number, cause: unknown): string {
  if (elapsedMs >= timeoutMs * 0.9) {
    return `No se pudo conectar al dispositivo BLE ${address} tras ${timeoutMs}ms.`;
  }
  const detail = cause instanceof Error && cause.message ? ` (${cause.message})` : '';
  return `No se pudo conectar al dispositivo BLE ${address}: falló a los ${elapsedMs}ms${detail}. ¿Está el adaptador encendido y cerca?`;
}
