import type { BytesLinearDecode } from '@/core/value_objects/sensor_definition';
import { decodeCandidate, type ProbableCandidate, type VagCandidate } from '@/core/value_objects/vag_candidate';

/** SPEC 0085: texts of the detail screen for a formula nobody has confirmed on this car. Pure. */

/** Decimals worth showing for one step of the raw value. */
function decimalsOf({ mul, div }: BytesLinearDecode): number {
  const step = Math.abs(mul / div);
  return step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3;
}

export function probableOf(candidate: VagCandidate | undefined): ProbableCandidate | undefined {
  return candidate?.state === 'probable' ? candidate : undefined;
}

export function candidateValueText(candidate: ProbableCandidate, rawHex: string | undefined): string {
  if (rawHex === undefined) return 'Sin lectura todavía';
  const value = decodeCandidate(candidate, rawHex);
  if (value === null) return 'Sin valor: la respuesta no encaja con la fórmula';
  return `≈ ${value.toFixed(decimalsOf(candidate.decode)).replace('.', ',')} ${candidate.unit || '(unidad desconocida)'}`;
}
