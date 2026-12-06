/**
 * SPEC 0062 RF6: fuel litres from the engine ECU (DID 14B4) and from the instrument cluster
 * (714 DID 2206), shown side by side on either one's detail card so the user can compare them
 * with the gauge. No other derived value.
 */
export const ENGINE_FUEL_REF = 'DID:14B4';
export const CLUSTER_FUEL_REF = 'DID:2206@714';

/** The other half of the pair, or null when `key` is not one of them. */
export function fuelCompanion(key: string): string | null {
  if (key === ENGINE_FUEL_REF) return CLUSTER_FUEL_REF;
  if (key === CLUSTER_FUEL_REF) return ENGINE_FUEL_REF;
  return null;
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
