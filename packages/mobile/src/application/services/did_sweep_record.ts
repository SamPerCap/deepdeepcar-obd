import { DiscoveredCode, isProtectedSupport } from '@/core/value_objects/discovered_code';
import { didHex } from '@/application/services/did_sweep_plan';

/**
 * SPEC 0065 RF2/RF4 — what the sweep records per DID and per chunk (pure). Raw bytes are kept in full:
 * nothing is decoded or truncated here.
 */
export type SweepDidStatus = 'SUPPORTED' | 'NOT_SUPPORTED' | 'LOCKED' | 'NEGATIVE' | 'NO_RESPONSE' | 'ERROR';
/** UDS session the answer came from: 01 default, 03 extended. */
export type SweepSession = '01' | '03';
export type SweepErrorKind = 'busy' | 'timeout' | 'adapter' | 'protocol';

export interface SweepDidResult {
  readonly did: number;
  readonly status: SweepDidStatus;
  readonly session: SweepSession;
  /** NEGATIVE / LOCKED only. */
  readonly nrc?: number;
  /** SUPPORTED only: the whole payload after `62 hi lo`. */
  readonly bytes?: readonly number[];
  /** ERROR only. */
  readonly error?: SweepErrorKind;
}

export interface SweepChunkStats {
  readonly n: number;
  readonly positive: number;
  /** Count per NRC, keys as 2-hex uppercase ('31'). */
  readonly nrcCounts: Readonly<Record<string, number>>;
  readonly noResponse: number;
  readonly errors: number;
  readonly durationMs: number;
}

/** One row of `did_sweep_hits` (RF4). */
export interface SweepHit {
  readonly ecu: string;
  readonly did: string;
  readonly bytesHex: string;
  readonly length: number;
  readonly session: SweepSession;
}

/** Everything persisted at the end of a chunk (or when the sweep stops inside it), in one batch. */
export interface SweepChunkRecord {
  readonly vehicleId: string;
  readonly ecu: string;
  readonly start: number;
  readonly end: number;
  /** Last DID probed in this chunk. */
  readonly doneUntil: number;
  readonly at: number;
  readonly stats: SweepChunkStats;
  readonly hits: readonly SweepHit[];
}

const hex2 = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');

export function bytesToHex(bytes: readonly number[]): string {
  return bytes.map(hex2).join('');
}

export function hexToBytes(hex: string): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < hex.length; i += 2) out.push(parseInt(hex.slice(i, i + 2), 16));
  return out;
}

/** RF2: same «protected» definition as the Explorer and the extended-session retry (SPEC 0057). */
export function isProtectedResult(r: SweepDidResult): boolean {
  if (r.status !== 'LOCKED' && r.status !== 'NEGATIVE') return false;
  return isProtectedSupport(r.status, r.nrc);
}

export function chunkStats(results: readonly SweepDidResult[], durationMs: number): SweepChunkStats {
  const nrcCounts: Record<string, number> = {};
  let positive = 0;
  let noResponse = 0;
  let errors = 0;
  for (const r of results) {
    if (r.status === 'SUPPORTED') positive++;
    else if (r.status === 'NO_RESPONSE') noResponse++;
    else if (r.status === 'ERROR') errors++;
    else {
      const key = hex2(r.nrc ?? 0x31); // NOT_SUPPORTED carries no nrc: it is 0x31 by definition
      nrcCounts[key] = (nrcCounts[key] ?? 0) + 1;
    }
  }
  return { n: results.length, positive, nrcCounts, noResponse, errors, durationMs };
}

export function toHits(ecu: string, results: readonly SweepDidResult[]): SweepHit[] {
  return results
    .filter((r) => r.status === 'SUPPORTED' && r.bytes !== undefined)
    .map((r) => ({ ecu, did: didHex(r.did), bytesHex: bytesToHex(r.bytes ?? []), length: (r.bytes ?? []).length, session: r.session }));
}

/** RF4: hits as discovery codes of their unit (merged with `mergeCodes`, which never downgrades). */
export function hitsToCodes(hits: readonly SweepHit[]): DiscoveredCode[] {
  return hits.map((h) => {
    const sampleBytes = hexToBytes(h.bytesHex);
    return DiscoveredCode.create({ kind: 'DID', id: h.did, ecuAddress: h.ecu, status: 'SUPPORTED', payloadLength: sampleBytes.length, sampleBytes });
  });
}
