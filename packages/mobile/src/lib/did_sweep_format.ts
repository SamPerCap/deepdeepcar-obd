import type { SweepExport, SweepChunkRow, SweepHitRow } from '@/services/did_sweep_repository';
import { bytesToHex, hexToBytes } from '@/application/services/did_sweep_record';
import { ecuName } from '@/core/constants/ecu_names';

/** SPEC 0065 RF5/RF6 — bundle block and UI texts of the exploratory DID sweep (pure). */

const VIN_CHAR = /[A-HJ-NPR-Z0-9]/;
const X = 0x58;

/**
 * RF5: a VIN-like run of ASCII inside a raw payload (17+ VIN characters with a digit and a letter
 * outside A-F, the `log_anonymizer` rule) is replaced byte by byte with 'X'. Length is kept.
 */
export function maskVinBytes(bytes: readonly number[]): number[] {
  const out = [...bytes];
  let i = 0;
  while (i < out.length) {
    if (!VIN_CHAR.test(String.fromCharCode(out[i]))) {
      i++;
      continue;
    }
    let j = i;
    while (j < out.length && VIN_CHAR.test(String.fromCharCode(out[j]))) j++;
    const run = String.fromCharCode(...out.slice(i, j));
    if (j - i >= 17 && /[G-HJ-NPR-Z]/.test(run) && /[0-9]/.test(run)) out.fill(X, i, j);
    i = j;
  }
  return out;
}

export interface BundleSweepHit {
  readonly ecu: string;
  readonly did: string;
  readonly hex: string;
  readonly length: number;
  readonly session: '01' | '03';
}

/** SPEC 0071 RF7: discovered vs pending of one unit's default plan. */
export interface BundleSweepUnit {
  readonly ecu: string;
  readonly name: string;
  readonly planned: number;
  readonly done: number;
  readonly pct: number;
  readonly hits: number;
  /** done / running / pending / absent. */
  readonly state: string;
}

/** SPEC 0071 RF7: background settings at export time. */
export interface BundleSweepBackground {
  readonly enabled: boolean;
  readonly order: readonly string[];
  /** Most of the bus time the sweep holds while a trip logs. */
  readonly share: number;
}

export interface BundleDidSweep {
  readonly runs: SweepExport['runs'];
  readonly chunks: SweepChunkRow[];
  readonly hits: BundleSweepHit[];
  /** SPEC 0071 (bundle v5). */
  readonly units?: readonly BundleSweepUnit[];
  readonly background?: BundleSweepBackground;
}

/** RF5: `context.didSweep` (every hit, no cap), VIN-like payloads masked; SPEC 0071 adds per-unit progress and settings. */
export function toBundleDidSweep(data: SweepExport, extra: { units?: readonly BundleSweepUnit[]; background?: BundleSweepBackground } = {}): BundleDidSweep {
  return {
    runs: data.runs,
    chunks: data.chunks,
    hits: data.hits.map((h: SweepHitRow) => ({ ecu: h.ecu, did: h.did, hex: bytesToHex(maskVinBytes(hexToBytes(h.hex))), length: h.length, session: h.session })),
    ...(extra.units ? { units: extra.units } : {}),
    ...(extra.background ? { background: extra.background } : {})
  };
}

const hex4 = (n: number): string => n.toString(16).toUpperCase().padStart(4, '0');

/** «0x1100-0x11FF: 12 respuestas, 240 no compatibles, 4 protegidos» (RF6). */
export function chunkSummaryText(start: number, end: number, stats: { positive: number; nrcCounts: Readonly<Record<string, number>>; noResponse: number; errors: number }): string {
  const nrc = stats.nrcCounts;
  const notSupported = nrc['31'] ?? 0;
  const protectedCount = (nrc['33'] ?? 0) + (nrc['22'] ?? 0) + (nrc['7E'] ?? 0) + (nrc['7F'] ?? 0);
  const otherNrc = Object.entries(nrc)
    .filter(([k]) => !['31', '33', '22', '7E', '7F'].includes(k))
    .reduce((n, [, v]) => n + v, 0);
  const parts = [`${stats.positive} ${stats.positive === 1 ? 'respuesta' : 'respuestas'}`, `${notSupported} no compatibles`, `${protectedCount} protegidos`];
  if (otherNrc > 0) parts.push(`${otherNrc} rechazados`);
  if (stats.noResponse > 0) parts.push(`${stats.noResponse} sin respuesta`);
  if (stats.errors > 0) parts.push(`${stats.errors} con error`);
  return `0x${hex4(start)}-0x${hex4(end)}: ${parts.join(', ')}`;
}

/** «Cuadro de instrumentos (714)» — unit label of the sweep screen. */
export function sweepUnitLabel(ecu: string): string {
  const name = ecuName(ecu);
  return name.includes(ecu) ? name : `${name} (${ecu})`;
}
