import type { CodeKind } from '@/core/value_objects/discovered_code';
import type { ThresholdBands } from '@/core/value_objects/threshold_bands';

/** Umbrales del catálogo: bandas fijas o del perfil de tensión (P1-5). `basis` = criterio o fuente. */
export type CatalogThresholds = (ThresholdBands & { readonly basis: string }) | { readonly profile: 'voltage'; readonly basis: string };

/** Origen de la entrada del catálogo (RF1). */
export type SensorSource = 'obd_standard' | 'vag_curated';

/** Forma de render prevista (misma unión literal que VizKind de sensor_display_catalog). */
export type SensorVizKind = 'line' | 'gauge' | 'boolean';

/** Lineal por bytes estilo SAE J1979: raw = big-endian(bytes) → raw * mul / div + offset. */
export interface BytesLinearDecode {
  readonly type: 'BYTES_LINEAR';
  /** Nº de bytes big-endian esperados (1..4). */
  readonly bytes: number;
  readonly mul: number;
  /** Nunca 0 (validado por el esquema Zod del catálogo). */
  readonly div: number;
  readonly offset: number;
}

/** Lineal 1-byte scale/offset — compatible con las fórmulas ODX LINEAR actuales. */
export interface ScaleOffsetDecode {
  readonly type: 'LINEAR';
  readonly scale: number;
  readonly offset: number;
}

/** Bit aislado del byte 0 — compatible con las fórmulas ODX BITFIELD actuales. */
export interface BitfieldDecode {
  readonly type: 'BITFIELD';
  /** 0..7. */
  readonly bitPosition: number;
}

export type SensorDecodeSpec = BytesLinearDecode | ScaleOffsetDecode | BitfieldDecode;

/**
 * Entrada del catálogo de identificación empaquetado (RF1). `code` usa EXACTAMENTE
 * el formato de DiscoveredCode.id (hex mayúsculas sin 0x: PID 2 chars, DID 4 chars)
 * para que el cruce de identifyCodes sea un lookup directo.
 */
export interface SensorDefinition {
  readonly kind: CodeKind;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly decode: SensorDecodeSpec;
  readonly category: string;
  /** Requeridos salvo decode BITFIELD (el esquema lo fuerza). */
  readonly min?: number;
  readonly max?: number;
  readonly vizKind: SensorVizKind;
  readonly decimals: number;
  readonly source: SensorSource;
  /** Etiqueta ODX legada ('IDE00193') — solo entradas VAG. Clave del mapa de
   * loadOdxFormulas() y `did` de los derivados retro-compat (RF5). */
  readonly odxId?: string;
  /** Sin umbrales → el estado de la lectura es «No disponible», nunca «Correcto». */
  readonly thresholds?: CatalogThresholds;
}

/** Clave canónica de cruce del catálogo: 'PID:0C', 'DID:0093'. */
export function sensorKey(kind: CodeKind, code: string): string {
  return `${kind}:${code}`;
}

const SENSOR_KEY_PATTERN = /^(PID|DID):([0-9A-F]+)$/;

/**
 * Inversa de sensorKey (SPEC 0034): 'PID:0C' → { kind: 'PID', code: '0C' };
 * cualquier otro string (p. ej. el odxId legado 'IDE00193') → null.
 * Nota: duplica deliberadamente el patrón de parseRefString (sensor_reader,
 * 0033) para no invertir la dependencia core←services; mantener en sync.
 */
export function parseSensorKey(key: string): { kind: CodeKind; code: string } | null {
  const match = SENSOR_KEY_PATTERN.exec(key);
  if (!match) {
    return null;
  }
  return { kind: match[1] === 'PID' ? 'PID' : 'DID', code: match[2] };
}
