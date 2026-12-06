import { loadVagCatalog, catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import type { SensorDefinition, SensorVizKind } from '@/core/value_objects/sensor_definition';
import { ESSENTIAL_REFS } from '@/core/constants/essential_sensors';
import { catalogKey, definitionKey, parseSensorKey, sensorKey } from '@/core/value_objects/sensor_definition';
import type { CodeKind } from '@/core/value_objects/discovered_code';
import { classifyBands, voltageBands, type ThresholdBands } from '@/core/value_objects/threshold_bands';
import type { Traffic } from '@/core/value_objects/traffic';
import type { VoltageProfile } from '@/core/constants/voltage_profiles';
import { currentVoltageProfile } from '@/store/vehicle_profile_store';

/**
 * PRESENTATION metadata by canonical ref ('PID:0C'/'DID:0093') or legacy
 * odxId ('IDE00193'), resolved over the WHOLE 0032 catalog (SPEC 0034, RF2/
 * RF4). Render heuristic: vizKind ALWAYS comes from the curated SensorDefinition;
 * thresholds from the catalog (`thresholds`, docs/CATALOG_THRESHOLDS.md); gaugeMax from GAUGE_MAX_EXTRAS;
 * no thresholds → thresholds/bands null and the state is «No disponible».
 */

/** SPEC 0068: + 'value' | 'state' | 'bits' (one union with the domain). */
export type VizKind = SensorVizKind;

export interface GaugeThreshold {
  limit?: number;
  state: 'ok' | 'warn' | 'danger';
  text: string;
}

export interface DisplayMeta {
  category: string;
  vizKind: VizKind;
  decimals: number;
  gaugeMax: number | null; // gauge ceiling; null for line/boolean
  thresholds: readonly GaugeThreshold[] | null;
  /** Catalog thresholds (voltage profile already applied). null → state «No disponible». */
  bands: ThresholdBands | null;
}

/**
 * Audit P1-9 — shape of a sensor for the UI (previously in the legacy catalog
 * `lib/sensor_catalog.ts`, now deleted). `did` is the read ref (VAG odxId or canonical ref).
 */
export interface SensorCatalogEntry {
  did: string;
  name: string;
  unit: string;
  kind: 'LINEAR' | 'BITFIELD';
  min?: number;
  max?: number;
}

/**
 * SPEC 0068: what the value/state/bits views and the dial scale need. Kept out of DisplayMeta so the
 * legacy DISPLAY_META registry stays identical. `displayMin/Max` = the catalog `display` range of a
 * gauge/line, else min/max: the dial is drawn on it; validity and line hard limits stay min/max.
 */
export interface VizExtras {
  displayMin?: number;
  displayMax?: number;
  decode: SensorDefinition['decode'];
  states?: SensorDefinition['states'];
  bits?: SensorDefinition['bits'];
}

export interface ResolvedDisplayMeta extends DisplayMeta, SensorCatalogEntry, VizExtras {} // + did/name/unit/kind/min/max

export const MAX_WIDGETS = 3;

export { ESSENTIAL_REFS };

/** Synchronous static fallback (no discovery yet): the first essentials. */
export const DEFAULT_PINNED: readonly string[] = ESSENTIAL_REFS.slice(0, MAX_WIDGETS);

/** Gauge ceiling not yet modeled in SensorDefinition, by odxId (VAG) or canonical ref. */
const GAUGE_MAX_EXTRAS: Readonly<Record<string, number>> = { IDE00193: 30 };

const ZONE_TEXT = { ok: 'Normal', warn: 'Revisar', danger: 'Problema' } as const;

/** Bands → Gauge/LineChart zones, sorted bottom to top. No limits → null. */
export function bandsToGaugeThresholds(b: ThresholdBands | null): GaugeThreshold[] | null {
  if (!b) return null;
  const out: GaugeThreshold[] = [];
  const push = (limit: number | undefined, state: GaugeThreshold['state']): void => {
    if (limit !== undefined) out.push({ limit, state, text: ZONE_TEXT[state] });
  };
  push(b.dangerLow, 'danger');
  push(b.warnLow, 'warn');
  push(b.warnHigh, 'ok');
  push(b.dangerHigh, 'warn');
  const top: GaugeThreshold['state'] = b.dangerHigh !== undefined ? 'danger' : b.warnHigh !== undefined ? 'warn' : 'ok';
  out.push({ state: top, text: ZONE_TEXT[top] });
  return out.length > 1 ? out : null;
}

/** Effective thresholds of a definition; the voltage ones come from the profile (P1-5). */
export function bandsFor(def: SensorDefinition, profile: VoltageProfile = currentVoltageProfile()): ThresholdBands | null {
  const t = def.thresholds;
  if (!t) return null;
  if ('profile' in t) return voltageBands(profile);
  const { dangerLow, warnLow, warnHigh, dangerHigh } = t;
  return { dangerLow, warnLow, warnHigh, dangerHigh };
}

function toDisplayMeta(def: SensorDefinition): DisplayMeta {
  const key = def.odxId ?? definitionKey(def);
  const bands = bandsFor(def);
  return {
    category: def.category,
    vizKind: def.vizKind,
    decimals: def.decimals,
    gaugeMax: GAUGE_MAX_EXTRAS[key] ?? null,
    thresholds: bandsToGaugeThresholds(bands),
    bands
  };
}

/** State of a reading of this sensor. No thresholds or no data → 'grey' (No disponible), never 'green'. */
export function readingTraffic(meta: Pick<DisplayMeta, 'bands'> | undefined, value: number | null | undefined): Traffic {
  if (value === null || value === undefined) return 'grey';
  return classifyBands(value, meta?.bands ?? null);
}

/** Legacy registry by odxId (0026 backward compat; asserted by the 0026 tests). Identical to pre-0034. */
export const DISPLAY_META: Readonly<Record<string, DisplayMeta>> = Object.fromEntries(
  loadVagCatalog().map((def): [string, DisplayMeta] => [def.odxId ?? def.code, toDisplayMeta(def)])
);

/** Resolves the SensorDefinition behind a canonical ref or a legacy odxId. */
export function definitionForRef(ref: string): SensorDefinition | undefined {
  if (parseSensorKey(ref)) {
    return catalogIndex().get(ref);
  }
  return loadVagCatalog().find((d) => d.odxId === ref);
}

/**
 * ref/odxId → domain + presentation over the WHOLE 0032 catalog (21 entries).
 * undefined if there is no entry (e.g. an unidentified SUPPORTED code: without a
 * formula there is no render — not pinnable, RF2). The result's `did` = the input
 * ref (the caller's UI key), NOT normalized.
 */
export function getDisplayMeta(ref: string): ResolvedDisplayMeta | undefined {
  const def = definitionForRef(ref);
  if (!def) {
    return undefined;
  }
  return {
    did: ref,
    name: def.name,
    unit: def.unit,
    kind: def.decode.type === 'BITFIELD' ? 'BITFIELD' : 'LINEAR',
    min: def.min,
    max: def.max,
    displayMin: def.display?.min ?? def.min,
    displayMax: def.display?.max ?? def.max,
    decode: def.decode,
    states: def.states,
    bits: def.bits,
    ...toDisplayMeta(def)
  };
}

/** Label of the "all" category. */
export const ALL_CATEGORY = 'Todos';

/** ['Todos', ...categories present in order of appearance]. OCP: derived from the catalog. */
export function listCategories(refs: readonly string[]): string[] {
  const seen: string[] = [];
  for (const ref of refs) {
    const category = getDisplayMeta(ref)?.category;
    if (category && !seen.includes(category)) {
      seen.push(category);
    }
  }
  return [ALL_CATEGORY, ...seen];
}

/** Refs that pass the filter. ALL_CATEGORY → all. Pure function (CA7 0026). */
export function filterByCategory(refs: readonly string[], category: string): string[] {
  if (category === ALL_CATEGORY) {
    return [...refs];
  }
  return refs.filter((r) => getDisplayMeta(r)?.category === category);
}

/** State of the pin button. (ported from telemetry_advanced.js) */
export type PinState = 'pinned' | 'available' | 'limit';

export function pinButtonState(ref: string, pinned: readonly string[]): PinState {
  if (pinned.includes(ref)) {
    return 'pinned';
  }
  return pinned.length >= MAX_WIDGETS ? 'limit' : 'available';
}

export const PIN_LABELS: Record<PinState, string> = {
  pinned: 'Anclado ✓',
  available: 'Anclar a inicio',
  limit: 'Límite alcanzado'
};

/**
 * RF4/CA4 migration: a pre-0034 persisted odxId ('IDE00193') → its canonical
 * ref ('DID:0093'); a canonical ref passes through as is; an unknown string
 * is returned unchanged (sanitizePinned will filter it).
 */
export function migrateStoredPin(stored: string): string {
  if (parseSensorKey(stored)) {
    return stored;
  }
  const def = loadVagCatalog().find((d) => d.odxId === stored);
  return def ? sensorKey(def.kind, def.code) : stored;
}

/** Migrates + dedupes + filters to renderable refs + caps to MAX_WIDGETS. MAY return empty (the caller supplies the fallback). */
export function sanitizePinned(stored: readonly string[]): string[] {
  const migrated = stored.map(migrateStoredPin);
  return [...new Set(migrated)].filter((r) => getDisplayMeta(r) !== undefined).slice(0, MAX_WIDGETS);
}

/** normalizePinned from 0026, generalized: never empty → DEFAULT_PINNED. */
export function normalizePinned(stored: readonly string[]): string[] {
  const valid = sanitizePinned(stored);
  return valid.length ? valid : [...DEFAULT_PINNED];
}

/** Minimal shape the pins default needs (IdentifiedSensor is structurally assignable). */
export interface PinCandidate {
  readonly identified: boolean;
  readonly kind: CodeKind;
  readonly code: string;
  /** SPEC 0062: owning unit; defaults never pin another unit's code (engine only, as before). */
  readonly ecuAddress?: string;
}

/**
 * RF4: vehicle default = the essentials this car has, then the other identified
 * sensors, capped to MAX_WIDGETS; nothing identified → DEFAULT_PINNED.
 */
export function defaultPinnedRefs(sensors: readonly PinCandidate[]): string[] {
  const identified = sensors
    .filter((s) => s.identified)
    .map((s) => catalogKey(s.kind, s.code, s.ecuAddress))
    .filter((ref) => !ref.includes('@'));
  const available = new Set(identified);
  const ordered = [...ESSENTIAL_REFS.filter((r) => available.has(r)), ...identified];
  const refs = [...new Set(ordered)].slice(0, MAX_WIDGETS);
  return refs.length ? refs : [...DEFAULT_PINNED];
}

/** Drops pins the ECU has definitively rejected in discovery (order kept). */
export function dropRejectedPins(refs: readonly string[], rejected: ReadonlySet<string>): string[] {
  return refs.filter((r) => !rejected.has(r));
}
