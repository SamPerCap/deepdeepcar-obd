/**
 * SPEC 0079 — per-vehicle correction of a decoded reading, for a car that sends a value on the
 * wrong scale (Ibiza 6F: PID 2F scaled against ~60 L on a 40 L tank). Pure; the entries live in
 * `infrastructure/sensor_corrections.json`.
 */
export interface SensorCorrection {
  readonly vehicleId: string;
  /** Catalog key ('PID:2F', 'DID:2206@714'). */
  readonly ref: string;
  readonly mul: number;
  readonly add: number;
  readonly min?: number;
  readonly max?: number;
  /** Spanish, shown in the sensor detail. */
  readonly reason: string;
  /** Where the numbers come from (trip files, dates); not shown. */
  readonly evidence: string;
}

/** `value * mul + add`, clamped to [min, max] when given. */
export function applyCorrection(value: number, correction: Pick<SensorCorrection, 'mul' | 'add' | 'min' | 'max'>): number {
  let out = value * correction.mul + correction.add;
  if (correction.min !== undefined && out < correction.min) out = correction.min;
  if (correction.max !== undefined && out > correction.max) out = correction.max;
  return out;
}

/** «× 1,5 · máx. 100» (Spanish UI text). */
export function correctionFormulaText(correction: Pick<SensorCorrection, 'mul' | 'add' | 'min' | 'max'>): string {
  const num = (n: number): string => String(n).replace('.', ',');
  const parts: string[] = [];
  if (correction.mul !== 1) parts.push(`× ${num(correction.mul)}`);
  if (correction.add !== 0) parts.push(`${correction.add > 0 ? '+' : '−'} ${num(Math.abs(correction.add))}`);
  if (correction.min !== undefined) parts.push(`mín. ${num(correction.min)}`);
  if (correction.max !== undefined) parts.push(`máx. ${num(correction.max)}`);
  return parts.join(' · ');
}
