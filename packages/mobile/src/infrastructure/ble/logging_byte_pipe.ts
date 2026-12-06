import type { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { errorMeta } from '@/lib/error_meta';
import { logDebug, logWarn } from '@/lib/logger';

/** Printable ASCII of an ELM327 frame (CR → \r) to read the log without decoding hex. */
export function printableAscii(buf: Buffer): string {
  return buf
    .toString('latin1')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/[^\x20-\x7e\\]/g, '.');
}

/** Requests whose response identifies the car (VIN 09 02, UDS F190, serial no. F18C, FAZIT F17C): their rx is not logged. */
const IDENTIFYING_TX = /^(0902|22F190|22F18C|22F17C)/;

/**
 * SPEC 0054 RF2 - BleBytePipe decorator that records each request with
 * `requestId`, tx/rx and duration. Never changes bytes or errors: it only observes.
 * Sits outside the 0044 recording (sees the same as the connector).
 */
export class LoggingBleBytePipe implements BleBytePipe {
  private requestId = 0;

  constructor(
    private readonly inner: BleBytePipe,
    private readonly now: () => number = Date.now
  ) {}

  async open(address: string): Promise<void> {
    const t0 = this.now();
    try {
      await this.inner.open(address);
      logDebug('elm327_io', 'pipe open', { durationMs: this.now() - t0 });
    } catch (error) {
      logWarn('elm327_io', 'pipe open failed', { ...errorMeta(error), durationMs: this.now() - t0 });
      throw error;
    }
  }

  close(): Promise<void> {
    logDebug('elm327_io', 'pipe close', { requests: this.requestId });
    return this.inner.close();
  }

  isOpen(): boolean {
    return this.inner.isOpen();
  }

  onDisconnected(listener: (error: Error) => void): () => void {
    return this.inner.onDisconnected?.(listener) ?? (() => undefined);
  }

  async writeAndRead(data: Buffer, timeoutMs?: number): Promise<Buffer> {
    const requestId = ++this.requestId;
    const tx = printableAscii(data);
    const t0 = this.now();
    try {
      const rx = await this.inner.writeAndRead(data, timeoutMs);
      if (IDENTIFYING_TX.test(data.toString('latin1').replace(/\s/g, '').toUpperCase())) {
        logDebug('elm327_io', `#${requestId} ${tx} -> [identificador omitido]`, { requestId, tx, rxBytes: rx.length, durationMs: this.now() - t0 });
        return rx;
      }
      logDebug('elm327_io', `#${requestId} ${tx} -> ${printableAscii(rx)}`, {
        requestId,
        tx,
        rxHex: rx.toString('hex'),
        durationMs: this.now() - t0
      });
      return rx;
    } catch (error) {
      logWarn('elm327_io', `#${requestId} ${tx} failed`, {
        requestId,
        tx,
        txHex: data.toString('hex'),
        durationMs: this.now() - t0,
        ...errorMeta(error)
      });
      throw error;
    }
  }

  async drain(quietMs: number, maxMs: number): Promise<void> {
    await this.inner.drain(quietMs, maxMs);
  }
}
