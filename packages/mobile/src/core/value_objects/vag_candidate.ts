import type { BytesLinearDecode, SensorDefinition } from '@/core/value_objects/sensor_definition';

/**
 * SPEC 0085 — a formula taken from other Volkswagen group cars (OBDb) for a DID our car answers.
 * `confirmed` = agrees with a known signal of this car; `probable` = fits, but nothing proves it;
 * `rejected` = wrong here, it never carries a decode.
 */
interface CandidateBase {
  readonly code: string;
  /** Request id of the unit that owns the DID; omitted = engine (7E0). */
  readonly ecu?: string;
  /** Bytes the car answers with; null = announced but never read. */
  readonly bytes: number | null;
  readonly nameEn: string;
  /** Formula as written in the source pack. */
  readonly formula: string;
  /** Different formulas the pack has for this code. */
  readonly formulas: number;
  /** Spanish: why it has this state. */
  readonly reason: string;
}

interface ReadableCandidate extends CandidateBase {
  readonly name: string;
  /** '' = the source gives none. */
  readonly unit: string;
  readonly decode: BytesLinearDecode;
  readonly min: number;
  readonly max: number;
  /** Why this formula among several. */
  readonly choice: string;
}

export interface ProbableCandidate extends ReadableCandidate {
  readonly state: 'probable';
}

export interface RejectedCandidate extends CandidateBase {
  readonly state: 'rejected';
}

/** The comparison behind a confirmed formula; repeated by `scripts/vag_candidates.py verify`. */
export interface CandidateEvidence {
  readonly ref: string;
  /** Known signal × factor = expected value (default 1). */
  readonly factor?: number;
  readonly tolerance: number;
  /** Extra tolerance per second between both reads, for values that only grow. */
  readonly driftPerS?: number;
  readonly maxGapS: number;
  readonly pairs: number;
}

export interface ConfirmedCandidate extends ReadableCandidate {
  readonly state: 'confirmed';
  readonly evidence: CandidateEvidence;
  readonly sensor: Pick<SensorDefinition, 'summary' | 'typical' | 'category' | 'vizKind' | 'decimals' | 'min' | 'max' | 'display'>;
}

export type VagCandidate = ConfirmedCandidate | ProbableCandidate | RejectedCandidate;

/**
 * Value of a raw answer, null when it does not have exactly the bytes of the formula or falls outside
 * its range: a missing byte is never guessed and a longer answer is never cut.
 */
export function decodeCandidate({ decode, min, max }: Pick<ProbableCandidate, 'decode' | 'min' | 'max'>, rawHex: string): number | null {
  if (rawHex.length !== decode.bytes * 2 || !/^[0-9A-F]+$/i.test(rawHex)) return null;
  const unsigned = parseInt(rawHex, 16);
  const range = 256 ** decode.bytes;
  const raw = decode.signed === true && unsigned >= range / 2 ? unsigned - range : unsigned;
  const value = (raw * decode.mul) / decode.div + decode.offset;
  return value >= min && value <= max ? value : null;
}
