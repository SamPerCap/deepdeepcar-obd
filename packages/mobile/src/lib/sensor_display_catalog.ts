import { loadVagCatalog, catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import { parseSensorKey, sensorKey } from '@/core/value_objects/sensor_definition';
import type { CodeKind } from '@/core/value_objects/discovered_code';
import { classifyBands, voltageBands, type ThresholdBands } from '@/core/value_objects/threshold_bands';
import type { Traffic } from '@/core/value_objects/traffic';
import type { VoltageProfile } from '@/core/constants/voltage_profiles';
import { currentVoltageProfile } from '@/store/vehicle_profile_store';

/**
 * Metadatos de PRESENTACIÓN por ref canónica ('PID:0C'/'DID:0093') u odxId
 * legado ('IDE00193'), resueltos sobre TODO el catálogo 0032 (SPEC 0034, RF2/
 * RF4). Heurística de render: vizKind SIEMPRE viene de la SensorDefinition
 * curada; umbrales desde el catálogo (`thresholds`, docs/CATALOG_THRESHOLDS.md); gaugeMax desde GAUGE_MAX_EXTRAS;
 * sin umbrales → thresholds/bands null y el estado es «No disponible».
 */

export type VizKind = 'line' | 'gauge' | 'boolean';

export interface GaugeThreshold {
  limit?: number;
  state: 'ok' | 'warn' | 'danger';
  text: string;
}

export interface DisplayMeta {
  category: string;
  vizKind: VizKind;
  decimals: number;
  gaugeMax: number | null; // techo del gauge; null para line/boolean
  thresholds: readonly GaugeThreshold[] | null;
  /** Umbrales del catálogo (perfil de tensión ya aplicado). null → estado «No disponible». */
  bands: ThresholdBands | null;
}

/**
 * Auditoría P1-9 — forma de un sensor para la UI (antes en el catálogo legado
 * `lib/sensor_catalog.ts`, ya borrado). `did` es la ref de lectura (odxId VAG o ref canónica).
 */
export interface SensorCatalogEntry {
  did: string;
  name: string;
  unit: string;
  kind: 'LINEAR' | 'BITFIELD';
  min?: number;
  max?: number;
}

export interface ResolvedDisplayMeta extends DisplayMeta, SensorCatalogEntry {} // + did/name/unit/kind/min/max

export const MAX_WIDGETS = 3;

/** Refs canónicas del catálogo VAG curado, en orden de fichero (0032 §4). */
const VAG_REFS: readonly string[] = loadVagCatalog().map((d) => sensorKey(d.kind, d.code));

/** Fallback estático síncrono (sin descubrimiento): los 3 HVAC VAG como refs canónicas (RF4). */
export const DEFAULT_PINNED: readonly string[] = VAG_REFS.slice(0, MAX_WIDGETS);

/** Techo del gauge aún no modelado en SensorDefinition, por odxId (VAG) o ref canónica. */
const GAUGE_MAX_EXTRAS: Readonly<Record<string, number>> = { IDE00193: 30 };

const ZONE_TEXT = { ok: 'Normal', warn: 'Revisar', danger: 'Problema' } as const;

/** Bandas → zonas del Gauge/LineChart, ordenadas de abajo arriba. Sin límites → null. */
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

/** Umbrales efectivos de una definición; los de tensión salen del perfil (P1-5). */
export function bandsFor(def: SensorDefinition, profile: VoltageProfile = currentVoltageProfile()): ThresholdBands | null {
  const t = def.thresholds;
  if (!t) return null;
  if ('profile' in t) return voltageBands(profile);
  const { dangerLow, warnLow, warnHigh, dangerHigh } = t;
  return { dangerLow, warnLow, warnHigh, dangerHigh };
}

function toDisplayMeta(def: SensorDefinition): DisplayMeta {
  const key = def.odxId ?? sensorKey(def.kind, def.code);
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

/** Estado de una lectura de este sensor. Sin umbrales o sin dato → 'grey' (No disponible), nunca 'green'. */
export function readingTraffic(meta: Pick<DisplayMeta, 'bands'> | undefined, value: number | null | undefined): Traffic {
  if (value === null || value === undefined) return 'grey';
  return classifyBands(value, meta?.bands ?? null);
}

/** Registro legado por odxId (retro-compat 0026; lo assertan los tests de 0026). Idéntico a pre-0034. */
export const DISPLAY_META: Readonly<Record<string, DisplayMeta>> = Object.fromEntries(
  loadVagCatalog().map((def): [string, DisplayMeta] => [def.odxId ?? def.code, toDisplayMeta(def)])
);

/** Resuelve la SensorDefinition detrás de una ref canónica o de un odxId legado. */
function definitionForRef(ref: string): SensorDefinition | undefined {
  if (parseSensorKey(ref)) {
    return catalogIndex().get(ref);
  }
  return loadVagCatalog().find((d) => d.odxId === ref);
}

/**
 * ref/odxId → dominio + presentación sobre TODO el catálogo 0032 (21 entradas).
 * undefined si no hay entrada (p. ej. un código SUPPORTED sin identificar: sin
 * fórmula no hay render — no anclable, RF2). `did` del resultado = el ref de
 * entrada (clave de UI del llamador), NO se normaliza.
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
    ...toDisplayMeta(def)
  };
}

/** Etiqueta de la categoría "todas". */
export const ALL_CATEGORY = 'Todos';

/** ['Todos', ...categorías presentes en orden de aparición]. OCP: derivado del catálogo. */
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

/** Refs que pasan el filtro. ALL_CATEGORY → todas. Función pura (CA7 0026). */
export function filterByCategory(refs: readonly string[], category: string): string[] {
  if (category === ALL_CATEGORY) {
    return [...refs];
  }
  return refs.filter((r) => getDisplayMeta(r)?.category === category);
}

/** Estado del botón anclar. (portado de telemetry_advanced.js) */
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
 * Migración RF4/CA4: un odxId persistido pre-0034 ('IDE00193') → su ref
 * canónica ('DID:0093'); una ref canónica pasa tal cual; un string desconocido
 * se devuelve sin cambios (lo filtrará sanitizePinned).
 */
export function migrateStoredPin(stored: string): string {
  if (parseSensorKey(stored)) {
    return stored;
  }
  const def = loadVagCatalog().find((d) => d.odxId === stored);
  return def ? sensorKey(def.kind, def.code) : stored;
}

/** Migra + dedup + filtra a refs renderizables + cap a MAX_WIDGETS. PUEDE devolver vacía (el fallback lo pone el llamador). */
export function sanitizePinned(stored: readonly string[]): string[] {
  const migrated = stored.map(migrateStoredPin);
  return [...new Set(migrated)].filter((r) => getDisplayMeta(r) !== undefined).slice(0, MAX_WIDGETS);
}

/** normalizePinned de 0026, generalizado: nunca vacía → DEFAULT_PINNED. */
export function normalizePinned(stored: readonly string[]): string[] {
  const valid = sanitizePinned(stored);
  return valid.length ? valid : [...DEFAULT_PINNED];
}

/** Forma mínima que necesita el default de pins (IdentifiedSensor es estructuralmente asignable). */
export interface PinCandidate {
  readonly identified: boolean;
  readonly kind: CodeKind;
  readonly code: string;
}

/** RF4: default del vehículo = primeros MAX_WIDGETS identificados-con-fórmula; sin identificados → VAG. */
export function defaultPinnedRefs(sensors: readonly PinCandidate[]): string[] {
  const refs = sensors
    .filter((s) => s.identified)
    .map((s) => sensorKey(s.kind, s.code))
    .slice(0, MAX_WIDGETS);
  return refs.length ? refs : [...DEFAULT_PINNED];
}
