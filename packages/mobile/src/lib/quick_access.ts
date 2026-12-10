import { getDisplayMeta } from '@/lib/sensor_display_catalog';
import { preferFuelLitres } from '@/lib/fuel_crosscheck';

/**
 * SPEC 0058 — quick access on Home: favourites and one-tap presets.
 * A preset is a list of canonical refs in priority order (not catalog
 * categories, whose names may change), shown only with the codes this car offers.
 * Selecting a preset only changes what the Home row shows; favourites are untouched.
 */

export type QuickPresetId = 'temperatures' | 'consumption' | 'start_battery';

export type QuickSelection = 'favorites' | QuickPresetId;

export interface QuickPreset {
  readonly id: QuickPresetId;
  readonly label: string;
  readonly refs: readonly string[];
}

export const QUICK_PRESETS: readonly QuickPreset[] = [
  // Coolant, oil, intake air, ambient, catalyst (bank 1 sensor 1).
  { id: 'temperatures', label: 'Temperaturas', refs: ['PID:05', 'PID:5C', 'PID:0F', 'PID:46', 'PID:3C'] },
  // Fuel rate, MAF (fallback route for the rate), speed, load, tank level.
  { id: 'consumption', label: 'Consumo', refs: ['PID:5E', 'PID:10', 'PID:0D', 'PID:04', 'PID:2F'] },
  // Module voltage, rpm, coolant (cold start), run time since start.
  { id: 'start_battery', label: 'Arranque y batería', refs: ['PID:42', 'PID:0C', 'PID:05', 'PID:1F'] }
];

/**
 * Value tiles in the Home quick-access row. Home reads every ref sequentially
 * on the single ELM327 channel once per second (`useLiveReadings`).
 */
export const MAX_QUICK_TILES = 4;

/**
 * Reads per Home tick: 2 health refs + MAX_WIDGETS (3) + MAX_QUICK_TILES (4).
 * At an estimated ~80-120 ms per request over BLE (Vgate iCar Pro, not yet measured
 * on the car) 9 reads take ~0.7-1.1 s, which keeps roughly one refresh per second.
 * Raising any cap past this budget slows down every value on Home.
 */
export const HOME_POLL_BUDGET = 9;

/** Codes of the preset that the car offers, in preset order, capped. */
export function presetRefs(preset: QuickPreset, carRefs: Iterable<string>): string[] {
  const car = new Set(carRefs);
  // SPEC 0079: the tank level in litres (DID 14B4) when the car offers it.
  return preferFuelLitres(preset.refs, car).filter((r) => car.has(r)).slice(0, MAX_QUICK_TILES);
}

/** Presets with at least one code on this car. */
export function availablePresets(carRefs: Iterable<string>): QuickPreset[] {
  const car = [...carRefs];
  return QUICK_PRESETS.filter((p) => presetRefs(p, car).length > 0);
}

/**
 * Favourites that can be shown as live tiles: codes with a catalog formula. SPEC 0062: that includes
 * another unit's catalog code ('DID:2203@714'); a raw code of another ECU has no formula and stays in «Sensores».
 */
export function favoriteTileRefs(
  favorites: readonly string[],
  isTelemetryRef: (ref: string) => boolean = (ref) => getDisplayMeta(ref) !== undefined
): string[] {
  return favorites.filter((k) => isTelemetryRef(k)).slice(0, MAX_QUICK_TILES);
}

export function quickTileRefs(selection: QuickSelection, favorites: readonly string[], carRefs: Iterable<string>): string[] {
  if (selection === 'favorites') return favoriteTileRefs(favorites);
  const preset = QUICK_PRESETS.find((p) => p.id === selection);
  return preset ? presetRefs(preset, carRefs) : [];
}
