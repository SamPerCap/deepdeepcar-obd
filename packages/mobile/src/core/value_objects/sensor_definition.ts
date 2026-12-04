import type { CodeKind } from '@/core/value_objects/discovered_code';
import type { ThresholdBands } from '@/core/value_objects/threshold_bands';

/** Catalog thresholds: fixed bands or from the voltage profile (Audit P1-5). `basis` = criterion or source. */
export type CatalogThresholds = (ThresholdBands & { readonly basis: string }) | { readonly profile: 'voltage'; readonly basis: string };

/** Origin of the catalog entry (RF1). */
export type SensorSource = 'obd_standard' | 'vag_curated' | 'obdb';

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
  /** Raw read as two's complement over `bytes` bytes (SAE signed PIDs, e.g. 32). */
  readonly signed?: boolean;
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
  /** Spanish display name (SPEC 0056). */
  readonly name: string;
  /** SAE / original English name, for search. */
  readonly nameEn: string;
  /** Plain Spanish: what it is and why it matters. */
  readonly summary: string;
  /** Hand-written normal value; only where `thresholds` cannot generate it. */
  readonly typical?: string;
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
  /** OBDb signal id ('IBIZA_EOT_ECM') — `obdb` entries only (SPEC 0059), for traceability to the source. */
  readonly obdbId?: string;
  /** No thresholds → the reading status is «No disponible», never «Correcto». */
  readonly thresholds?: CatalogThresholds;
}

/** Canonical catalog join key: 'PID:0C', 'DID:0093'. */
export function sensorKey(kind: CodeKind, code: string): string {
  return `${kind}:${code}`;
}

/**
 * Mode 01 PIDs 00, 20, 40, 60... are support bitmaps, not sensors (SAE J1979).
 * The scanner reports base+0x20 as supported (it is the continuation bit), so callers
 * that turn discovery into sensors skip them (SPEC 0056).
 */
export function isSupportBitmapPid(kind: CodeKind, code: string): boolean {
  return kind === 'PID' && parseInt(code, 16) % 0x20 === 0;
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
