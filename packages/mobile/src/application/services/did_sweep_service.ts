import { ENGINE_ECU_ADDRESS } from '@/core/constants/ecu_names';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import { ProtocolError } from '@/core/exceptions/protocol_error';
import { AdapterUnsupportedError } from '@/core/exceptions/adapter_unsupported_error';
import { didHex, type SweepChunk } from '@/application/services/did_sweep_plan';
import {
  chunkStats,
  isProtectedResult,
  toHits,
  type SweepChunkRecord,
  type SweepChunkStats,
  type SweepDidResult,
  type SweepSession
} from '@/application/services/did_sweep_record';

/**
 * SPEC 0065 RF2/RF3 — exploratory DID sweep runner. Read-only by construction: the only request it
 * builds is `22 hi lo`; the extended session goes through `openExtendedSession` (10 03, whose
 * TesterPresent keep-alive is the existing handler's). Never 27/2E/31/2F/14. Ports only (DIP): the
 * wiring puts each request in its own transport mutex operation at `live` priority.
 */
export interface DidSweepPorts {
  /** One `22 hi lo` to `ecu` (one mutex op). Resolves with the UDS answer; throws NRC/NO DATA/timeouts. */
  request(ecu: string, data: Buffer): Promise<Buffer>;
  /** Session the unit is in right now. */
  sessionOf(ecu: string): SweepSession;
  /** Fresh 10 03 attempt; false = rejected. */
  openExtendedSession(ecu: string): Promise<boolean>;
  /** Back to the default session, which stops the unit's TesterPresent. Never rejects. */
  closeExtendedSession(ecu: string): Promise<void>;
  /** Persists one chunk record (progress + statistics + hits) and merges its hits into discovery. */
  saveChunk(record: SweepChunkRecord): Promise<void>;
  /** Resolves after `ms`, or earlier when `signal` aborts. */
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
  now(): number;
  log?(message: string, meta: Record<string, unknown>): void;
  /**
   * SPEC 0071 RF4: pause between DIDs (and after each chunk) decided by the bus pacer; replaces the
   * fixed `delayMs` sleep. Absent = SPEC 0065 behaviour.
   */
  pace?(signal?: AbortSignal): Promise<void>;
  /** SPEC 0071 RF4: give the transport mutex back before a write, a back-off or a 10 03 (no-op when not held). */
  release?(): void;
}

export interface SweepProgressEvent {
  readonly ecu: string;
  /** DIDs probed in this run for this unit. */
  readonly done: number;
  /** DIDs planned in this run for this unit. */
  readonly total: number;
  readonly hits: number;
  readonly currentDid: string | null;
  /** Set when a chunk was just persisted. */
  readonly chunk?: { readonly start: number; readonly end: number; readonly stats: SweepChunkStats };
}

export interface DidSweepOptions {
  readonly vehicleId: string;
  readonly delayMs: number;
  readonly backoffMs: number;
  readonly signal?: AbortSignal;
  readonly onProgress?: (event: SweepProgressEvent) => void;
  /** SPEC 0071 RF2: NO_RESPONSE answers in a row that end the run as `silent` (absent = never). */
  readonly silentRun?: number;
  /** SPEC 0071 RF2: units known to stay quiet while the bus answers: their NO_RESPONSE are recorded, never `silent`. */
  readonly silentExempt?: ReadonlySet<string>;
}

export interface DidSweepResult {
  readonly cancelled: boolean;
  readonly requests: number;
  readonly hits: number;
  /** Units skipped because the adapter cannot address them (no receive filter). */
  readonly skippedUnits: readonly string[];
  /** SPEC 0071 RF2: ended by a run of NO_RESPONSE (ignition off); those answers were not recorded. */
  readonly silent?: boolean;
  /** SPEC 0071 RF2: the unit that went silent. */
  readonly silentEcu?: string;
  /** SPEC 0071 RF2: DIDs that got any answer but NO_RESPONSE in this run (the bus was alive). */
  /** Units that gave at least one answer (positive or negative) in this run. */
  readonly answeredUnits?: string[];
}

const NRC_OUT_OF_RANGE = 0x31;
const NRC_SECURITY_DENIED = 0x33;
const NRC_BUSY = 0x21;
const TIMEOUTS_BEFORE_BACKOFF = 3;

/** The unit cannot be addressed at all: abandon it for this run. */
class UnitUnreachable extends Error {}
/** Aborted during a back-off: the DID is left unprobed (not recorded), so a resume asks it again. */
class SweepStopped extends Error {}
/** SPEC 0071 RF2: a run of NO_RESPONSE (ignition off): the run ends, the trailing no-responses are dropped. */
class SweepSilent extends Error {}

/** Outcome of one bus exchange, before any retry. */
type Attempt = { kind: 'result'; result: SweepDidResult } | { kind: 'busy' } | { kind: 'timeout' };

class SweepRun {
  private requests = 0;
  private totalHits = 0;
  private consecutiveTimeouts = 0;
  private consecutiveSilent = 0;
  private silent = false;
  private silentEcu: string | null = null;
  private readonly answeredUnits = new Set<string>();
  private reprobing = false;
  private lastEcu: string | null = null;
  /** Units that rejected 10 03 in this run: not asked again. */
  private readonly extendedRejected = new Set<string>();
  private readonly skipped = new Set<string>();
  private readonly perUnit = new Map<string, { done: number; total: number; hits: number }>();

  constructor(
    private readonly ports: DidSweepPorts,
    private readonly opts: DidSweepOptions,
    plan: readonly SweepChunk[]
  ) {
    for (const c of plan) {
      const u = this.perUnit.get(c.ecu) ?? { done: 0, total: 0, hits: 0 };
      u.total += c.ids.length;
      this.perUnit.set(c.ecu, u);
    }
  }

  private get aborted(): boolean {
    return this.opts.signal?.aborted === true;
  }

  async run(plan: readonly SweepChunk[]): Promise<DidSweepResult> {
    try {
      for (const chunk of plan) {
        if (this.aborted || this.silent) break;
        if (this.skipped.has(chunk.ecu)) continue;
        await this.runChunk(chunk);
      }
    } finally {
      this.ports.release?.();
    }
    const result = { cancelled: this.aborted, requests: this.requests, hits: this.totalHits, skippedUnits: [...this.skipped], answeredUnits: [...this.answeredUnits] };
    return this.silent ? { ...result, silent: true, silentEcu: this.silentEcu ?? undefined } : result;
  }

  /** Pause between two DIDs: the pacer when wired (SPEC 0071), else the fixed delay. */
  private gap(): Promise<void> {
    return this.ports.pace ? this.ports.pace(this.opts.signal) : this.ports.sleep(this.opts.delayMs, this.opts.signal);
  }

  private async runChunk(chunk: SweepChunk): Promise<void> {
    if (chunk.ecu !== this.lastEcu) {
      this.consecutiveSilent = 0; // a silent run belongs to one unit
      this.lastEcu = chunk.ecu;
    }
    const started = this.ports.now();
    const results: SweepDidResult[] = [];
    try {
      for (let i = 0; i < chunk.ids.length && !this.aborted; i++) {
        const did = chunk.ids[i];
        this.emit(chunk.ecu, didHex(did));
        results.push(await this.probe(chunk.ecu, did));
        this.unit(chunk.ecu).done++;
        if (i < chunk.ids.length - 1 && !this.aborted) await this.gap();
      }
      if (!this.aborted) await this.reprobeProtected(chunk.ecu, results);
    } catch (error) {
      this.ports.release?.();
      if (error instanceof UnitUnreachable) {
        this.skipped.add(chunk.ecu);
        this.ports.log?.('unit skipped: the adapter cannot address it', { ecu: chunk.ecu });
        return; // nothing of this unit was readable: no progress recorded, a later run tries again
      }
      if (error instanceof SweepStopped) {
        await this.persist(chunk, results, started);
        return;
      }
      if (error instanceof SweepSilent) {
        this.silent = true;
        this.silentEcu = chunk.ecu;
        let dropped = 0;
        // Only the silent run's own answers (the main loop's tail), never results a re-probe left in place.
        const limit = this.reprobing ? 0 : Math.max(0, (this.opts.silentRun ?? 1) - 1);
        while (dropped < limit && results.length > 0 && results[results.length - 1].status === 'NO_RESPONSE') {
          results.pop();
          dropped++;
        }
        this.unit(chunk.ecu).done = Math.max(0, this.unit(chunk.ecu).done - dropped);
        this.ports.log?.('sweep stopped: no answers in a row (ignition off?)', { ecu: chunk.ecu, run: this.opts.silentRun });
        await this.persist(chunk, results, started);
        return;
      }
      await this.persist(chunk, results, started); // link loss: keep what was probed, resumable
      throw error;
    }
    this.ports.release?.();
    await this.persist(chunk, results, started);
    if (this.ports.pace && !this.aborted) await this.ports.pace(this.opts.signal);
  }

  private async persist(chunk: SweepChunk, results: readonly SweepDidResult[], started: number): Promise<void> {
    if (results.length === 0) return;
    const now = this.ports.now();
    const complete = results.length === chunk.ids.length;
    const stats = chunkStats(results, now - started);
    const hits = toHits(chunk.ecu, results);
    await this.ports.saveChunk({
      vehicleId: this.opts.vehicleId,
      ecu: chunk.ecu,
      start: chunk.start,
      end: chunk.end,
      doneUntil: complete ? chunk.end : results[results.length - 1].did,
      at: now,
      stats,
      hits
    });
    this.totalHits += hits.length;
    this.unit(chunk.ecu).hits += hits.length;
    this.emit(chunk.ecu, null, { start: chunk.start, end: chunk.end, stats });
  }

  /**
   * RF2: protected answers get one more try in 10 03, if the unit accepts it. A gateway unit goes back
   * to the default session right after: its TesterPresent costs a header/filter switch every 2 s for as
   * long as it stays open, and the trip pays for it. The engine shares the header and the handler with
   * the live reads, so its session stays open.
   */
  private async reprobeProtected(ecu: string, results: SweepDidResult[]): Promise<void> {
    const protectedIdx = results.map((r, i) => (isProtectedResult(r) ? i : -1)).filter((i) => i >= 0);
    if (protectedIdx.length === 0 || this.extendedRejected.has(ecu) || this.ports.sessionOf(ecu) === '03') return;
    this.ports.release?.(); // the 10 03 is an `interactive` op: holding the burst lease would deadlock
    if (!(await this.ports.openExtendedSession(ecu))) {
      this.extendedRejected.add(ecu);
      return;
    }
    this.reprobing = true;
    try {
      for (const i of protectedIdx) {
        if (this.aborted) return;
        await this.gap();
        if (this.aborted) return;
        results[i] = await this.probe(ecu, results[i].did);
      }
    } finally {
      this.reprobing = false;
      if (ecu !== ENGINE_ECU_ADDRESS) {
        this.ports.release?.(); // the close is an `interactive` op too
        await this.ports.closeExtendedSession(ecu);
      }
    }
  }

  /** One DID: a single exchange, plus one retry after a back-off on busy (0x21) or a third timeout in a row. */
  private async probe(ecu: string, did: number): Promise<SweepDidResult> {
    const session = this.ports.sessionOf(ecu);
    const first = await this.attempt(ecu, did, session);
    if (first.kind === 'result') return this.watchSilence(ecu, first.result);
    if (first.kind === 'timeout' && this.consecutiveTimeouts < TIMEOUTS_BEFORE_BACKOFF) {
      return this.watchSilence(ecu, { did, status: 'NO_RESPONSE', session });
    }
    this.consecutiveTimeouts = 0;
    this.ports.release?.();
    await this.ports.sleep(this.opts.backoffMs, this.opts.signal);
    if (this.aborted) throw new SweepStopped();
    const second = await this.attempt(ecu, did, session);
    if (second.kind === 'result') return second.result;
    return { did, status: 'ERROR', session, error: second.kind };
  }

  /** SPEC 0071 RF2: counts NO_RESPONSE in a row; the `silentRun`-th ends the run. */
  private watchSilence(ecu: string, result: SweepDidResult): SweepDidResult {
    if (result.status !== 'NO_RESPONSE') {
      this.consecutiveSilent = 0;
      this.answeredUnits.add(ecu);
      return result;
    }
    if (this.opts.silentExempt?.has(ecu)) return result;
    this.consecutiveSilent++;
    const limit = this.opts.silentRun;
    if (limit !== undefined && this.consecutiveSilent >= limit) throw new SweepSilent();
    return result;
  }

  private async attempt(ecu: string, did: number, session: SweepSession): Promise<Attempt> {
    const hi = (did >> 8) & 0xff;
    const lo = did & 0xff;
    this.requests++;
    try {
      const resp = await this.ports.request(ecu, Buffer.from([0x22, hi, lo]));
      this.consecutiveTimeouts = 0;
      if (resp.length >= 3 && resp[0] === 0x7f) return nrcAttempt(did, resp[2], session);
      return { kind: 'result', result: classifyPositive(resp, did, hi, lo, session) };
    } catch (error) {
      if (error instanceof TimeoutError) {
        this.consecutiveTimeouts++;
        return { kind: 'timeout' };
      }
      this.consecutiveTimeouts = 0;
      if (error instanceof UDSNegativeResponseError) return nrcAttempt(did, error.errorCode, session);
      if (error instanceof AdapterUnsupportedError) {
        if (error.limitation === 'no_filter') throw new UnitUnreachable(error.message);
        return { kind: 'result', result: { did, status: 'ERROR', session, error: 'adapter' } };
      }
      // Elm327Error (NO DATA, no answer from the unit) is a ProtocolError too, but means "nobody answered".
      if (error instanceof ProtocolError && error.name === 'Elm327Error') return { kind: 'result', result: { did, status: 'NO_RESPONSE', session } };
      if (error instanceof ProtocolError) return { kind: 'result', result: { did, status: 'ERROR', session, error: 'protocol' } };
      throw error; // link loss, no session, cancelled transport op: the sweep stops (resumable)
    }
  }

  private unit(ecu: string): { done: number; total: number; hits: number } {
    const u = this.perUnit.get(ecu) ?? { done: 0, total: 0, hits: 0 };
    this.perUnit.set(ecu, u);
    return u;
  }

  private emit(ecu: string, currentDid: string | null, chunk?: SweepProgressEvent['chunk']): void {
    const u = this.unit(ecu);
    this.opts.onProgress?.({ ecu, done: u.done, total: u.total, hits: u.hits, currentDid, chunk });
  }
}

function nrcAttempt(did: number, nrc: number, session: SweepSession): Attempt {
  return nrc === NRC_BUSY ? { kind: 'busy' } : { kind: 'result', result: classifyNrc(did, nrc, session) };
}

function classifyPositive(resp: Buffer, did: number, hi: number, lo: number, session: SweepSession): SweepDidResult {
  if (resp.length < 4 || resp[0] !== 0x62 || resp[1] !== hi || resp[2] !== lo) return { did, status: 'ERROR', session, error: 'protocol' };
  return { did, status: 'SUPPORTED', session, bytes: [...resp.slice(3)] };
}

/** Same mapping as discovery (`UdsDidScanner`): 31 not supported, 33 locked, the rest negative with its NRC. */
function classifyNrc(did: number, nrc: number, session: SweepSession): SweepDidResult {
  if (nrc === NRC_OUT_OF_RANGE) return { did, status: 'NOT_SUPPORTED', session };
  if (nrc === NRC_SECURITY_DENIED) return { did, status: 'LOCKED', session, nrc };
  return { did, status: 'NEGATIVE', session, nrc };
}

/**
 * Runs the plan in order. Stops after the in-flight request when `signal` aborts (progress of the
 * current chunk persisted). A link loss persists the current chunk's part and rethrows.
 */
export function runDidSweep(ports: DidSweepPorts, plan: readonly SweepChunk[], opts: DidSweepOptions): Promise<DidSweepResult> {
  return new SweepRun(ports, opts, plan).run(plan);
}
