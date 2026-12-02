import noble, { Characteristic, Peripheral } from '@stoprocent/noble';
import { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import { ELM327_PROMPT_BYTE } from '@/infrastructure/ble/elm327_codec';

export interface NobleBleBytePipeOptions {
  serviceUuid: string;
  rxCharacteristicUuid: string;
  txCharacteristicUuid: string;
  scanTimeoutMs: number;
  writeTimeoutMs: number;
}

function normalizeUuid(uuid: string): string {
  return uuid.replace(/-/g, '').toLowerCase();
}

/**
 * BleBytePipe over @stoprocent/noble (SPEC 0011, hardware session). Scans by
 * MAC address rather than advertised service UUID — BLE-UART-style ELM327
 * clones (Vgate iCar Pro included) commonly omit FFF0 from their
 * advertisement packet, only exposing it after connect. A single persistent
 * 'data' listener on the RX characteristic forwards bytes to whichever
 * writeAndRead() call is pending; ELM327 is strict request/response, so at
 * most one is ever in flight.
 */
export class NobleBleBytePipe implements BleBytePipe {
  private peripheral: Peripheral | undefined;
  private txChar: Characteristic | undefined;
  private rxChar: Characteristic | undefined;
  private openFlag = false;
  private pendingChunk: ((chunk: Buffer) => void) | undefined;

  constructor(private readonly options: NobleBleBytePipeOptions) {}

  isOpen(): boolean {
    return this.openFlag;
  }

  async open(address: string): Promise<void> {
    await noble.waitForPoweredOnAsync(this.options.scanTimeoutMs);
    const peripheral = await this.scanFor(address);

    await peripheral.connectAsync();
    const services = await peripheral.discoverServicesAsync([normalizeUuid(this.options.serviceUuid)]);
    if (services.length === 0) {
      await peripheral.disconnectAsync().catch(() => undefined);
      throw new ConnectionError(`BLE service ${this.options.serviceUuid} not found on ${address}.`);
    }

    const characteristics = await services[0].discoverCharacteristicsAsync([
      normalizeUuid(this.options.rxCharacteristicUuid),
      normalizeUuid(this.options.txCharacteristicUuid)
    ]);
    const rxChar = this.findCharacteristic(characteristics, this.options.rxCharacteristicUuid);
    const txChar = this.findCharacteristic(characteristics, this.options.txCharacteristicUuid);
    if (!rxChar || !txChar) {
      await peripheral.disconnectAsync().catch(() => undefined);
      throw new ConnectionError(`BLE RX/TX characteristics not found on ${address}.`);
    }

    await rxChar.subscribeAsync();
    rxChar.on('data', (chunk: Buffer) => this.pendingChunk?.(chunk));
    peripheral.once('disconnect', () => {
      this.openFlag = false;
    });

    this.peripheral = peripheral;
    this.rxChar = rxChar;
    this.txChar = txChar;
    this.openFlag = true;
  }

  async close(): Promise<void> {
    if (!this.openFlag) return;
    await this.rxChar?.unsubscribeAsync().catch(() => undefined);
    await this.peripheral?.disconnectAsync().catch(() => undefined);
    this.openFlag = false;
    this.peripheral = undefined;
    this.rxChar = undefined;
    this.txChar = undefined;
  }

  async writeAndRead(data: Buffer): Promise<Buffer> {
    if (!this.openFlag || !this.txChar) {
      throw new ConnectionError('NobleBleBytePipe.writeAndRead() called before open().');
    }
    const txChar = this.txChar;

    return new Promise<Buffer>((resolve, reject) => {
      let accumulated = Buffer.alloc(0);
      const timer = setTimeout(() => {
        this.pendingChunk = undefined;
        reject(new TimeoutError(this.options.writeTimeoutMs, 'BLE writeAndRead'));
      }, this.options.writeTimeoutMs);

      this.pendingChunk = (chunk: Buffer) => {
        accumulated = Buffer.concat([accumulated, chunk]);
        if (accumulated.includes(ELM327_PROMPT_BYTE)) {
          clearTimeout(timer);
          this.pendingChunk = undefined;
          resolve(accumulated);
        }
      };

      txChar.writeAsync(data, true).catch((error: unknown) => {
        clearTimeout(timer);
        this.pendingChunk = undefined;
        reject(new ConnectionError('BLE write failed.', error));
      });
    });
  }

  private scanFor(address: string): Promise<Peripheral> {
    const target = address.toLowerCase();

    return new Promise((resolve, reject) => {
      const cleanup = () => {
        clearTimeout(timer);
        noble.removeListener('discover', onDiscover);
      };

      const onDiscover = (peripheral: Peripheral) => {
        if (peripheral.address?.toLowerCase() !== target) return;
        cleanup();
        noble.stopScanningAsync().then(() => resolve(peripheral), reject);
      };

      const timer = setTimeout(() => {
        cleanup();
        noble
          .stopScanningAsync()
          .catch(() => undefined)
          .then(() =>
            reject(
              new ConnectionError(
                `No se encontró el dispositivo BLE ${address} tras ${this.options.scanTimeoutMs}ms de escaneo.`
              )
            )
          );
      }, this.options.scanTimeoutMs);

      noble.on('discover', onDiscover);
      noble.startScanningAsync([], false).catch((error) => {
        cleanup();
        reject(error);
      });
    });
  }

  private findCharacteristic(characteristics: Characteristic[], uuid: string): Characteristic | undefined {
    const normalized = normalizeUuid(uuid);
    return characteristics.find((c) => normalizeUuid(c.uuid) === normalized);
  }
}
