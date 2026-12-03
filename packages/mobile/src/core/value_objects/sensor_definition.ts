import type { CodeKind } from '@/core/value_objects/discovered_code';
import type { ThresholdBands } from '@/core/value_objects/threshold_bands';

/** Catalog thresholds: fixed bands or from the voltage profile (Audit P1-5). `basis` = criterion or source. */
export type CatalogThresholds = (ThresholdBands & { readonly basis: string }) | { readonly profile: 'voltage'; readonly basis: string };

/** Origin of the catalog entry (RF1). */
export type SensorSource = 'obd_standard' | 'vag_curated';

/** Intended render form (same literal union as VizKind of sensor_display_catalog). */
export type SensorVizKind = 'line' | 'gauge' | 'boolean';

/** Linear over bytes, SAE J1979 style: raw = big-endian(bytes) → raw * mul / div + offset. */
export interface BytesLinearDecode {
  readonly type: 'BYTES_LINEAR';
  /** Number of big-endian bytes expected (1..4). */
  readonly bytes: number;
  readonly mul: number;
  /** Never 0 (validated by the catalog Zod schema). */
  readonly div: number;
  readonly offset: number;
}

/** Linear 1-byte scale/offset — compatible with the current ODX LINEAR formulas. */
export interface ScaleOffsetDecode {
  readonly type: 'LINEAR';
  readonly scale: number;
  readonly offset: number;
}

/** Isolated bit of byte 0 — compatible with the current ODX BITFIELD formulas. */
export interface BitfieldDecode {
  readonly type: 'BITFIELD';
  /** 0..7. */
  readonly bitPosition: number;
}

export type SensorDecodeSpec = BytesLinearDecode | ScaleOffsetDecode | BitfieldDecode;

/**
 * Entry of the bundled identification catalog (RF1). `code` uses EXACTLY
 * the format of DiscoveredCode.id (uppercase hex without 0x: PID 2 chars, DID 4 chars)
 * so the identifyCodes join is a direct lookup.
 */
export interface SensorDefinition {
  readonly kind: CodeKind;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly decode: SensorDecodeSpec;
  readonly category: string;
  /** Required except BITFIELD decode (the schema enforces it). */
  readonly min?: number;
  readonly max?: number;
  readonly vizKind: SensorVizKind;
  readonly decimals: number;
  readonly source: SensorSource;
  /** Legacy ODX label ('IDE00193') — VAG entries only. Key of the map of
   * loadOdxFormulas() and `did` of the backward-compatible derived entries (RF5). */
  readonly odxId?: string;
  /** No thresholds → the reading status is «No disponible», never «Correcto». */
  readonly thresholds?: CatalogThresholds;
}

/** Canonical catalog join key: 'PID:0C', 'DID:0093'. */
export function sensorKey(kind: CodeKind, code: string): string {
  return `${kind}:${code}`;
}

const SENSOR_KEY_PATTERN = /^(PID|DID):([0-9A-F]+)$/;

/**
 * Inverse of sensorKey (SPEC 0034): 'PID:0C' → { kind: 'PID', code: '0C' };
 * any other string (e.g. the legacy odxId 'IDE00193') → null.
 * Note: deliberately duplicates the parseRefString pattern (sensor_reader,
 * 0033) so as not to invert the core←services dependency; keep in sync.
 * SPEC 0057: parseRefString also accepts an '@ECU' suffix ('DID:0030@7E1'); that
 * form is deliberately NOT a catalog key (other ECUs are never identified or pinned).
 */
export function parseSensorKey(key: string): { kind: CodeKind; code: string } | null {
  const match = SENSOR_KEY_PATTERN.exec(key);
  if (!match) {
    return null;
  }
  return { kind: match[1] === 'PID' ? 'PID' : 'DID', code: match[2] };
}
