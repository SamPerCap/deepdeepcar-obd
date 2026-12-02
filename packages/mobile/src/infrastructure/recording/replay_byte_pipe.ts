import { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { normalizeTxHex, type SessionTrace } from '@/core/value_objects/session_trace';

export const REPLAY_NO_DATA = 'NO DATA\r\r>';

export interface ReplayOptions {
  /** true: respeta la latencia tx→rx grabada; false: retardo fijo `delayMs`. */
  realtime?: boolean;
  delayMs?: number;
}

interface ReplayEntry {
  hex: string;
  latencyMs: number;
}

/**
 * SPEC 0044 — BleBytePipe que reproduce una traza. Para cada tx normalizado
 * devuelve el siguiente rx grabado tras ese mismo tx, en ciclo; un tx no visto
 * devuelve `NO DATA\r\r>` (CA4).
 */
export class ReplayBleBytePipe implements BleBytePipe {
  private readonly table = new Map<string, ReplayEntry[]>();
  private readonly cursor = new Map<string, number>();
  private opened = false;
  /** Esperas pendientes: close() las cancela y las resuelve, sin timers ni promesas colgadas. */
  private readonly timers = new Map<ReturnType<typeof setTimeout>, () => void>();

  constructor(trace: SessionTrace, private readonly options: ReplayOptions = {}) {
    let pending: { key: string; tMs: number } | null = null;
    for (const frame of trace.frames) {
      if (frame.dir === 'tx') pending = { key: normalizeTxHex(frame.hex), tMs: frame.tMs };
      else if (frame.dir === 'rx' && pending) {
        const list = this.table.get(pending.key) ?? [];
        list.push({ hex: frame.hex, latencyMs: Math.max(0, frame.tMs - pending.tMs) });
        this.table.set(pending.key, list);
        pending = null;
      }
    }
  }

  async open(_address: string): Promise<void> {
    this.opened = true;
  }

  async close(): Promise<void> {
    this.opened = false;
    const pending = [...this.timers];
    this.timers.clear();
    pending.forEach(([t, resolve]) => {
      clearTimeout(t);
      resolve();
    });
  }

  isOpen(): boolean {
    return this.opened;
  }

  async drain(_quietMs: number, _maxMs: number): Promise<void> {
    // nada buffereado en replay
  }

  async writeAndRead(data: Buffer): Promise<Buffer> {
    if (!this.opened) throw new ConnectionError('ReplayBleBytePipe.writeAndRead() before open().');
    const key = normalizeTxHex(data.toString('hex'));
    const list = this.table.get(key);
    if (!list || list.length === 0) {
      await this.wait(this.options.delayMs ?? 20);
      return Buffer.from(REPLAY_NO_DATA, 'ascii');
    }
    const i = this.cursor.get(key) ?? 0;
    this.cursor.set(key, (i + 1) % list.length);
    const entry = list[i];
    await this.wait(this.options.realtime ? entry.latencyMs : this.options.delayMs ?? 20);
    return Buffer.from(entry.hex, 'hex');
  }

  private wait(ms: number): Promise<void> {
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        this.timers.delete(t);
        resolve();
      }, ms);
      this.timers.set(t, resolve);
    });
  }
}
