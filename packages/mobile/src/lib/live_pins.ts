import { MAX_WIDGETS } from '@/lib/sensor_display_catalog';

/**
 * SPEC 0074 — «Fijar en En vivo»: the one glanceable concept (star and pin merged).
 * A pinned ref has a size: large = widget with chart (max 3), small = value tile (the first
 * MAX_QUICK_TILES with a formula are shown and polled). The two lists are disjoint.
 */
export type PinSize = 'large' | 'small';

export interface LivePins {
  readonly large: readonly string[];
  readonly small: readonly string[];
}

/** Stored record (app_meta `live_pins`). `large: null` = never configured → vehicle defaults. */
export interface LivePinsRecord {
  readonly v: 1;
  readonly large: readonly string[] | null;
  readonly small: readonly string[];
}

export const MAX_LARGE_PINS = MAX_WIDGETS;

/** Canonical keys, legacy odxIds ('IDE00193') accepted for large pins (migrated at load). */
const KEY_PATTERN = /^((PID|DID):[0-9A-F]+(@[0-9A-F]{3})?|[A-Z]{3}\d{5})$/;

export const EMPTY_PINS: LivePins = { large: [], small: [] };

export function sizeOf(pins: LivePins, ref: string): PinSize | undefined {
  if (pins.large.includes(ref)) return 'large';
  return pins.small.includes(ref) ? 'small' : undefined;
}

export function unpinRef(pins: LivePins, ref: string): LivePins {
  return { large: pins.large.filter((r) => r !== ref), small: pins.small.filter((r) => r !== ref) };
}

/** Pins `ref` at `size` (moving it from the other size). Large when 3 others are large: unchanged, `changed: false`. */
export function pinRef(pins: LivePins, ref: string, size: PinSize): { pins: LivePins; changed: boolean } {
  const current = sizeOf(pins, ref);
  if (current === size) return { pins, changed: false };
  const rest = unpinRef(pins, ref);
  if (size === 'large') {
    if (rest.large.length >= MAX_LARGE_PINS) return { pins, changed: false };
    return { pins: { large: [...rest.large, ref], small: rest.small }, changed: true };
  }
  return { pins: { large: rest.large, small: [...rest.small, ref] }, changed: true };
}

const unique = (refs: readonly string[]): string[] => [...new Set(refs)];

/**
 * One-time migration of the pre-0074 lists: pins become large, favourites small (minus the ones
 * already large). Nothing is dropped here; render-time filters stay where they were.
 */
export function migrateLegacyPins(legacyPins: readonly string[] | null, legacyFavorites: readonly string[]): LivePinsRecord {
  const large = legacyPins === null ? null : unique(legacyPins);
  const taken = new Set(large ?? []);
  return { v: 1, large, small: unique(legacyFavorites).filter((r) => !taken.has(r)) };
}

/** Large refs of a record override small ones (disjoint after resolution). */
export function withLarge(record: LivePinsRecord, large: readonly string[]): LivePins {
  const taken = new Set(large);
  return { large: [...large], small: record.small.filter((r) => !taken.has(r)) };
}

export function encodeLivePins(pins: LivePins | LivePinsRecord): string {
  return JSON.stringify({ v: 1, large: pins.large, small: pins.small });
}

/** Valid keys of a list (an unknown key is dropped, never the whole record); null when not a list. */
const keyList = (x: unknown): string[] | null =>
  Array.isArray(x) ? unique(x.filter((k): k is string => typeof k === 'string' && KEY_PATTERN.test(k))) : null;

/** Parsed record, or null when absent or structurally malformed (the caller migrates again). */
export function decodeLivePins(raw: string | null | undefined): LivePinsRecord | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { v?: unknown; large?: unknown; small?: unknown };
    if (parsed?.v !== 1) return null;
    const small = keyList(parsed.small);
    const large = parsed.large === null ? null : keyList(parsed.large);
    if (small === null || (parsed.large !== null && large === null)) return null;
    return { v: 1, large, small };
  } catch {
    return null;
  }
}
