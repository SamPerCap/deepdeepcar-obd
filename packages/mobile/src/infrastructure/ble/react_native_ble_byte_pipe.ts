import { BleManager, Device, Subscription, Characteristic } from 'react-native-ble-plx';
import { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import { ELM327_PROMPT_BYTE } from '@/infrastructure/ble/elm327_codec';
import { logInfo, logWarn } from '@/lib/logger';

/**
 * Configuration for the React Native BLE transport (SPEC 0024). El perfil GATT
 * (servicio + características RX/TX) YA NO se hardcodea: se auto-descubre al
 * conectar (ver `resolveChannel`). Un ELM327-BLE varía de perfil según el
 * firmware/lote (FFF0/FFF1/FFF2, FFE0/FFE1 en una sola característica,
 * 18F0/2AF0/2AF1, Nordic UART…); exigir un UUID fijo hacía que la conexión se
 * estableciera pero fuera inútil ("characteristics not found"). Solo quedan los
 * timeouts como configuración.
 */
export interface ReactNativeBleBytePipeOptions {
  connectTimeoutMs: number; // -> connectToDevice(id, { timeout: connectTimeoutMs })
  writeTimeoutMs: number; // cut-off for writeAndRead if the terminator never arrives
}

/** Canal serie resuelto sobre el dispositivo conectado (auto-descubierto). */
interface ResolvedChannel {
  serviceUuid: string;
  /** Característica de notify/indicate: bytes del ECU → app. */
  rxUuid: string;
  /** Característica de write: bytes app → ECU. Puede ser la MISMA que rx (perfil FFE0/FFE1). */
  txUuid: string;
  /** true si la característica de write soporta write-with-response; false → sin respuesta. */
  txWithResponse: boolean;
}

/**
 * UUIDs de servicio serie OBD conocidos, en orden de preferencia. Cuando el
 * dispositivo expone más de un servicio con característica notify+write, se elige
 * el primero de esta lista antes que uno genérico. No es un requisito: si el
 * adaptador usa otro servicio, igualmente se selecciona por capacidad.
 */
const KNOWN_OBD_SERVICES: readonly string[] = [
  'fff0', // Vgate iCar Pro v3+ / muchos ELM327 clones
  'ffe0', // Vgate iCar Pro (característica única FFE1 notify+write)
  '18f0', // "IOS-Vlink" / OBDLink (2AF0 notify / 2AF1 write)
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e' // Nordic UART Service (vLinker)
];

/**
 * Concrete BleBytePipe over react-native-ble-plx (SPEC 0024). Standalone BLE
 * transport for the mobile app — no Node backend involved. Connects directly
 * by MAC/id, discovers services/characteristics, y AUTO-SELECCIONA la
 * característica de notify (RX) y la de write (TX) por capacidad, en vez de
 * exigir un UUID fijo. Acumula chunks de notify hasta que el buffer contiene el
 * terminador de prompt del ELM327 '>' (0x3E). Como máximo un writeAndRead en
 * vuelo (ELM327 es estrictamente request/response).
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
  /** Rechaza el writeAndRead en vuelo cuando el enlace se cae (C2). */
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
    try {
      device = await this.manager.connectToDevice(address, {
        timeout: this.options.connectTimeoutMs
      });
    } catch (error) {
      throw new ConnectionError(
        `No se pudo conectar al dispositivo BLE ${address} tras ${this.options.connectTimeoutMs}ms.`,
        error
      );
    }

    await device.discoverAllServicesAndCharacteristics();

    const channel = await this.resolveChannel(device);
    if (!channel) {
      await this.manager.cancelDeviceConnection(device.id).catch(() => undefined);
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

  /** C2: corte no pedido — rechaza la petición en vuelo al momento (no espera al timeout) y avisa. */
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
      }; // cada chunk descartado reinicia la ventana de silencio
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

      // Elige el método de escritura según lo que soporte la característica: los
      // perfiles de una sola característica (FFE1) suelen ser write-without-response.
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
   * Auto-descubre el canal serie: recorre los servicios (los OBD conocidos
   * primero) y elige el primero que tenga una característica notificable (RX) y
   * una escribible (TX). Ambas pueden ser la MISMA característica (FFE0/FFE1).
   * Devuelve undefined si ningún servicio ofrece ese par (no es un ELM327-BLE).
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

/** Característica que puede empujar datos al app (notify o indicate). */
function isNotifyChar(c: Characteristic): boolean {
  return c.isNotifiable === true || c.isIndicatable === true;
}

/** Característica en la que el app puede escribir (con o sin respuesta). */
function isWriteChar(c: Characteristic): boolean {
  return c.isWritableWithResponse === true || c.isWritableWithoutResponse === true;
}

/** Índice de preferencia de un servicio (menor = antes). Los no conocidos van al final. */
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
