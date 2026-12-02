import { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import type { TraceFrame } from '@/core/value_objects/session_trace';
import { logWarn } from '@/lib/logger';

/** Destino de los frames. `append` puede ser síncrono o asíncrono; `flush` se llama al cerrar el pipe. */
export interface TraceSink {
  append(frame: TraceFrame): void | Promise<void>;
  flush?(): void | Promise<void>;
}

/**
 * SPEC 0044 — decorador de BleBytePipe que graba tx/rx/eventos con `seq`
 * creciente y `tMs` relativo al open. Nunca altera los bytes ni deja que un
 * fallo del sink rompa la lectura (CA1, CA2).
 */
export class RecordingBleBytePipe implements BleBytePipe {
  private seq = 0;
  private t0: number | null = null;

  constructor(
    private readonly inner: BleBytePipe,
    private readonly sink: TraceSink,
    private readonly now: () => number = Date.now
  ) {}

  async open(address: string): Promise<void> {
    await this.inner.open(address);
    this.t0 = this.now();
    this.record('open', '', 0);
  }

  async close(): Promise<void> {
    try {
      await this.inner.close();
    } finally {
      if (this.t0 !== null) {
        this.record('close', '');
        this.t0 = null;
        await this.safe(() => this.sink.flush?.());
      }
    }
  }

  isOpen(): boolean {
    return this.inner.isOpen();
  }

  onDisconnected(listener: (error: Error) => void): () => void {
    return this.inner.onDisconnected?.(listener) ?? (() => undefined);
  }

  async writeAndRead(data: Buffer, timeoutMs?: number): Promise<Buffer> {
    this.record('tx', data.toString('hex'));
    const response = await this.inner.writeAndRead(data, timeoutMs);
    this.record('rx', response.toString('hex'));
    return response;
  }

  async drain(quietMs: number, maxMs: number): Promise<void> {
    await this.inner.drain(quietMs, maxMs);
    this.record('drain', '');
  }

  private record(dir: TraceFrame['dir'], hex: string, tMs?: number): void {
    const elapsed = tMs ?? (this.t0 === null ? 0 : this.now() - this.t0);
    const frame: TraceFrame = { seq: this.seq++, tMs: elapsed, dir, hex };
    void this.safe(() => this.sink.append(frame));
  }

  private async safe(fn: () => void | Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (error) {
      logWarn('recording_pipe', 'trace sink failed', { error: String(error) });
    }
  }
}
