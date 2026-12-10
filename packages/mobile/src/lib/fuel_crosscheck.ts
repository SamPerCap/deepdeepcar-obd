/**
 * SPEC 0062 RF6: fuel litres from the engine ECU (DID 14B4) and from the instrument cluster
 * (714 DID 2206), shown side by side on either one's detail card so the user can compare them
 * with the gauge. No other derived value.
 */
export const ENGINE_FUEL_REF = 'DID:14B4';
export const CLUSTER_FUEL_REF = 'DID:2206@714';
/** SPEC 0079: the standard tank level in percent (J1979 PID 2F). */
export const FUEL_PERCENT_REF = 'PID:2F';

/**
 * The reading shown next to `key` in its detail, or null: engine ↔ cluster litres (0062 RF6), and
 * SPEC 0079: the percent PID shows the engine litres.
 */
export function fuelCompanion(key: string): string | null {
  if (key === ENGINE_FUEL_REF) return CLUSTER_FUEL_REF;
  if (key === CLUSTER_FUEL_REF) return ENGINE_FUEL_REF;
  if (key === FUEL_PERCENT_REF) return ENGINE_FUEL_REF;
  return null;
}

/**
 * SPEC 0079 RF6: where the app picks «the fuel level», litres are a direct reading and win over the
 * percent: PID 2F becomes DID 14B4 when the car offers 14B4. Order kept, no duplicates.
 */
export function preferFuelLitres(refs: readonly string[], carRefs: ReadonlySet<string>): string[] {
  if (!carRefs.has(ENGINE_FUEL_REF)) return [...refs];
  return [...new Set(refs.map((r) => (r === FUEL_PERCENT_REF ? ENGINE_FUEL_REF : r)))];
}

/** SPEC 0079: «En litros: 40,0 L» under the percent; null without a value. */
export function fuelLitresText(litresValue: number | null | undefined): string | null {
  if (litresValue === null || litresValue === undefined || !Number.isFinite(litresValue)) return null;
  return `En litros: ${litres(litresValue, 1)}`;
}

/** Spanish decimal comma. */
function litres(value: number, decimals: number): string {
  return `${value.toFixed(decimals).replace('.', ',')} L`;
}

/**
 * «Motor: 21,4 L · Cuadro: 22 L» when both values are known; null otherwise (one of them
 * unsupported or not read yet). Engine with one decimal (0.01 L resolution), cluster whole litres.
 */
export function fuelCrossCheckText(engineLitres: number | null | undefined, clusterLitres: number | null | undefined): string | null {
  if (engineLitres === null || engineLitres === undefined || !Number.isFinite(engineLitres)) return null;
  if (clusterLitres === null || clusterLitres === undefined || !Number.isFinite(clusterLitres)) return null;
  return `Motor: ${litres(engineLitres, 1)} · Cuadro: ${litres(clusterLitres, 0)}`;
}
