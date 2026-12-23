import type { CodeKind } from '@/core/value_objects/discovered_code';
import type { ThresholdBands } from '@/core/value_objects/threshold_bands';
import { ENGINE_ECU_ADDRESS } from '@/core/constants/ecu_names';

/** Catalog thresholds: fixed bands or from the voltage profile (Audit P1-5). `basis` = criterion or source. */
export type CatalogThresholds = (ThresholdBands & { readonly basis: string }) | { readonly profile: 'voltage'; readonly basis: string };

/** Origin of the catalog entry (RF1). 'obdb_vag' = SPEC 0085, OBDb formula of other VAG cars confirmed on this one. */
export type SensorSource = 'obd_standard' | 'vag_curated' | 'obdb' | 'obdb_vag';

/**
 * SPEC 0062: where an OBDb entry's formula was checked against a real capture. '6F' = a test
 * response from an Ibiza 6F (2018+, our platform); '6J' = only the previous generation; 'none' = never.
 */
export type CaptureEvidence = '6F' | '6J' | 'none';

/**
 * Intended render form (same literal union as VizKind of sensor_display_catalog). SPEC 0068:
 * 'value' = big number (odometers, counters), 'state' = labelled enum, 'bits' = list of flags.
 */
export type SensorVizKind = 'line' | 'gauge' | 'boolean' | 'value' | 'state' | 'bits';

/** SPEC 0068 RF4: physical scale of a gauge/line (inside min..max); `basis` = where it comes from. */
export interface DisplayRange {
  readonly min: number;
  readonly max: number;
  readonly basis: string;
}

/** SPEC 0068 RF2: labels of an enum by raw integer ('0' → 'N'). */
export interface StateTable {
  readonly basis: string;
  readonly labels: Readonly<Record<string, string>>;
}

/** SPEC 0068 RF2: meaning of each bit (bit 0 = LSB of the decoded integer). */
export interface BitTable {
  readonly basis: string;
  readonly flags: ReadonlyArray<{ readonly bit: number; readonly label: string }>;
}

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
  /** SPEC 0068: dial/scale range of a gauge or line; omitted = min..max. */
  readonly display?: DisplayRange;
  /** SPEC 0068: labels of a 'state' entry; omitted = the raw value is shown. */
  readonly states?: StateTable;
  /** SPEC 0068: flags of a 'bits' entry; omitted = the raw bits are shown. */
  readonly bits?: BitTable;
  readonly source: SensorSource;
  /** Legacy ODX label ('IDE00193') — VAG entries only. Key of the map of
   * loadOdxFormulas() and `did` of the backward-compatible derived entries (RF5). */
  readonly odxId?: string;
  /** OBDb signal id ('IBIZA_EOT_ECM') — `obdb` entries only (SPEC 0059), for traceability to the source. */
  readonly obdbId?: string;
  /** No thresholds → the reading status is «No disponible», never «Correcto». */
  readonly thresholds?: CatalogThresholds;
  /**
   * SPEC 0062 RF1: request address of the unit that owns the code ('714'); omitted = engine (7E0).
   * Catalog identity is (kind, code, ecu): a DID number means something else on another unit.
   */
  readonly ecu?: string;
  /** SPEC 0062: evidence of the formula on a real car (OBDb entries). */
  readonly capture?: CaptureEvidence;
  /** SPEC 0062 RF3: kept loadable for old pins, never probed by discovery. Says where the value lives now. */
  readonly deprecated?: string;
}

/** True when `ecu` is the engine (omitted or 7E0). */
function isEngineAddress(ecu: string | undefined): boolean {
  return ecu === undefined || ecu.toUpperCase() === ENGINE_ECU_ADDRESS;
}

/** Canonical catalog join key: 'PID:0C', 'DID:0093'. */
export function sensorKey(kind: CodeKind, code: string): string {
  return `${kind}:${code}`;
}

/**
 * SPEC 0062 RF1: key of a code on a given unit. Engine codes keep the bare key ('DID:11BD'), so pins
 * and favourites stay valid; any other unit carries its address ('DID:2203@714'). Same form as
 * sensor_reader.ts:refKey, so the catalog index answers a ref directly.
 */
export function catalogKey(kind: CodeKind, code: string, ecu?: string): string {
  const base = sensorKey(kind, code);
  return isEngineAddress(ecu) ? base : `${base}@${(ecu as string).toUpperCase()}`;
}

/** Catalog key of a definition (its own `ecu`, engine when omitted). */
export function definitionKey(def: Pick<SensorDefinition, 'kind' | 'code' | 'ecu'>): string {
  return catalogKey(def.kind, def.code, def.ecu);
}

/**
 * Mode 01 PIDs 00, 20, 40, 60... are support bitmaps, not sensors (SAE J1979).
 * The scanner reports base+0x20 as supported (it is the continuation bit), so callers
 * that turn discovery into sensors skip them (SPEC 0056).
 */
export function isSupportBitmapPid(kind: CodeKind, code: string): boolean {
  return kind === 'PID' && parseInt(code, 16) % 0x20 === 0;
}

const SENSOR_KEY_PATTERN = /^(PID|DID):([0-9A-F]+)(?:@([0-9A-F]{3}))?$/;

/**
 * Inverse of catalogKey (SPEC 0034, 0062): 'PID:0C' → { kind: 'PID', code: '0C' };
 * 'DID:2203@714' → { kind: 'DID', code: '2203', ecu: '714' }; any other string
 * (e.g. the legacy odxId 'IDE00193') → null. '@7E0' normalizes to the engine (no ecu).
 * Note: deliberately duplicates the parseRefString pattern (sensor_reader,
 * 0033) so as not to invert the core←services dependency; keep in sync.
 */
export function parseSensorKey(key: string): { kind: CodeKind; code: string; ecu?: string } | null {
  const match = SENSOR_KEY_PATTERN.exec(key);
  if (!match) {
    return null;
  }
  const kind: CodeKind = match[1] === 'PID' ? 'PID' : 'DID';
  return isEngineAddress(match[3]) ? { kind, code: match[2] } : { kind, code: match[2], ecu: match[3] };
}
