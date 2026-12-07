import { ENGINE_ECU_ADDRESS } from '@/core/constants/ecu_names';
import { deriveState, matchesQuery, type ExplorerItem, type ReadSlot } from '@/lib/explorer_view';

/**
 * SPEC 0058 — «Sensores» view. Pure logic on top of the Explorer items
 * (`lib/explorer_view.ts`): counters that double as filters, and grouping
 * by catalog category or by ECU. The screen only paints.
 */

/** Filters behind the four counters. */
export type CounterFilter = 'available' | 'protected' | 'not_compatible' | 'unidentified';

export type SensorsFilter = 'all' | CounterFilter | 'favorites' | 'sae' | 'oem';

export const COUNTER_FILTERS: readonly CounterFilter[] = ['available', 'protected', 'not_compatible', 'unidentified'];

/** Chips below the search (the state filters live in the counters). */
export const CHIP_FILTERS: readonly SensorsFilter[] = ['all', 'favorites', 'sae', 'oem'];

export const SENSORS_FILTER_LABELS: Readonly<Record<SensorsFilter, string>> = {
  all: 'Todos',
  available: 'Disponibles',
  protected: 'Protegidos',
  not_compatible: 'No compatibles',
  unidentified: 'Sin identificar',
  favorites: 'Favoritos',
  sae: 'SAE',
  oem: 'Fabricante'
};

export function isCounterFilter(filter: SensorsFilter): filter is CounterFilter {
  return (COUNTER_FILTERS as readonly string[]).includes(filter);
}

/** Route params are untyped at runtime: only accept a known filter. */
export function isSensorsFilter(value: unknown): value is SensorsFilter {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(SENSORS_FILTER_LABELS, value);
}

export interface SensorCounts {
  readonly total: number;
  readonly available: number;
  readonly protected: number;
  readonly notCompatible: number;
  /** No catalog definition, in any state: overlaps the three state buckets by design. */
  readonly unidentified: number;
}

type StateBucket = 'available' | 'protected' | 'not_compatible';

function bucketOf(item: ExplorerItem, slot: ReadSlot): StateBucket {
  const state = deriveState(item, slot);
  if (state === 'not_compatible' || state === 'protected') return state;
  return 'available';
}

export function countSensors(items: readonly ExplorerItem[], slots: Readonly<Record<string, ReadSlot>>): SensorCounts {
  let available = 0;
  let protectedCount = 0;
  let notCompatible = 0;
  let unidentified = 0;
  for (const item of items) {
    const bucket = bucketOf(item, slots[item.key]);
    if (bucket === 'available') available += 1;
    else if (bucket === 'protected') protectedCount += 1;
    else notCompatible += 1;
    if (!item.definition) unidentified += 1;
  }
  return { total: items.length, available, protected: protectedCount, notCompatible, unidentified };
}

export interface SensorsQuery {
  readonly query: string;
  readonly filter: SensorsFilter;
  readonly favorites: ReadonlySet<string>;
}

function matchesFilter(item: ExplorerItem, slot: ReadSlot, filter: SensorsFilter, favorites: ReadonlySet<string>): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'favorites':
      return favorites.has(item.key);
    case 'sae':
    case 'oem':
      return item.origin === filter;
    case 'unidentified':
      return !item.definition;
    default:
      return bucketOf(item, slot) === filter;
  }
}

/** Same buckets as `countSensors`, so a counter and its filtered list always agree. Input order. */
export function filterSensors(
  items: readonly ExplorerItem[],
  slots: Readonly<Record<string, ReadSlot>>,
  { query, filter, favorites }: SensorsQuery
): ExplorerItem[] {
  return items.filter((item) => matchesFilter(item, slots[item.key], filter, favorites) && matchesQuery(item, query));
}

export type SensorsGrouping = 'category' | 'ecu';

export const GROUPING_LABELS: Readonly<Record<SensorsGrouping, string>> = {
  category: 'Por categoría',
  ecu: 'Por centralita'
};

export const UNIDENTIFIED_GROUP = 'Sin identificar';

export interface SensorSection {
  readonly key: string;
  readonly title: string;
  readonly data: ExplorerItem[];
}

/**
 * By category: first-appearance order (the catalog's), codes without a definition last.
 * By ECU: engine first, then by address. Items keep their input order inside a section.
 */
export function groupSensors(items: readonly ExplorerItem[], grouping: SensorsGrouping): SensorSection[] {
  const sections = new Map<string, { title: string; data: ExplorerItem[] }>();
  for (const item of items) {
    const id = grouping === 'category' ? item.definition?.category ?? '' : item.ecuAddress;
    const title = grouping === 'category' ? item.definition?.category ?? UNIDENTIFIED_GROUP : item.ecuName;
    const section = sections.get(id);
    if (section) section.data.push(item);
    else sections.set(id, { title, data: [item] });
  }
  const keys = [...sections.keys()];
  if (grouping === 'category') {
    keys.sort((a, b) => Number(a === '') - Number(b === ''));
  } else {
    keys.sort((a, b) => Number(b === ENGINE_ECU_ADDRESS) - Number(a === ENGINE_ECU_ADDRESS) || a.localeCompare(b));
  }
  return keys.map((k) => {
    const s = sections.get(k) as { title: string; data: ExplorerItem[] };
    return { key: `${grouping}:${k}`, title: s.title, data: s.data };
  });
}

/**
 * SPEC 0073 — collapsible groups: a collapsed section keeps its header (title + `total`) and
 * loses its rows; while a search is typed nothing is collapsed (matches must be visible).
 */
export function collapseSections(
  sections: readonly SensorSection[],
  collapsed: ReadonlySet<string>,
  query: string
): Array<SensorSection & { readonly total: number; readonly collapsed: boolean }> {
  const searching = query.trim() !== '';
  return sections.map((s) => {
    const isCollapsed = !searching && collapsed.has(s.key);
    return { ...s, data: isCollapsed ? [] : s.data, total: s.data.length, collapsed: isCollapsed };
  });
}
