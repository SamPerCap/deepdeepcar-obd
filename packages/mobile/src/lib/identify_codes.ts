import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import type { CodeKind } from '@/core/value_objects/discovered_code';
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import { sensorKey } from '@/core/value_objects/sensor_definition';
import { catalogIndex, loadVagCatalog } from '@/infrastructure/sensor_catalog_loader';
import { codeLabel } from '@/lib/discovered_code_view';

/** Campos comunes de una entrada identificada (RF4). */
export interface IdentifiedSensorBase {
  readonly kind: CodeKind;
  readonly code: string;
  readonly ecuAddress: string;
  /** Etiqueta técnica existente: 'PID 0C' / 'IDE0093' (codeLabel). */
  readonly label: string;
  readonly payloadLength: number;
  readonly sampleBytes: readonly number[];
}

export interface IdentifiedKnownSensor extends IdentifiedSensorBase {
  readonly identified: true;
  readonly definition: SensorDefinition;
}

export interface UnidentifiedSensor extends IdentifiedSensorBase {
  readonly identified: false;
}

export type IdentifiedSensor = IdentifiedKnownSensor | UnidentifiedSensor;

/**
 * Cruza los códigos descubiertos contra el catálogo empaquetado (RF4).
 * Pura y sin IO: los llamadores le pasan las filas de discovery_repository;
 * `index` es inyectable para tests (por defecto, el índice del catálogo real).
 * Solo status 'SUPPORTED' produce entrada; el orden de entrada se preserva.
 */
export function identifyCodes(
  discovered: readonly DiscoveredCode[],
  index: ReadonlyMap<string, SensorDefinition> = catalogIndex()
): IdentifiedSensor[] {
  const out: IdentifiedSensor[] = [];
  for (const code of discovered) {
    if (code.status !== 'SUPPORTED') {
      continue;
    }
    const base: IdentifiedSensorBase = {
      kind: code.kind,
      code: code.id,
      ecuAddress: code.ecuAddress,
      label: codeLabel(code),
      payloadLength: code.payloadLength ?? 0,
      sampleBytes: code.sampleBytes ?? []
    };
    const definition = index.get(sensorKey(code.kind, code.id));
    out.push(definition ? { ...base, identified: true, definition } : { ...base, identified: false });
  }
  return out;
}

/** Type guard para narrowing en pantallas (SPEC 0034). */
export function isIdentified(s: IdentifiedSensor): s is IdentifiedKnownSensor {
  return s.identified;
}

/** Etiqueta técnica sin DiscoveredCode (mismo formato que codeLabel: 'PID 0C' / 'IDE0093'). */
function syntheticLabel(kind: CodeKind, code: string): string {
  return kind === 'PID' ? `PID ${code}` : `IDE${code}`;
}

/**
 * Fallback de RF1 (SPEC 0034): el catálogo VAG curado como sensores
 * identificados sintéticos cuando no hay descubrimiento persistido.
 * Identidades, no lecturas: payloadLength 0 y sampleBytes [] — el catálogo
 * curado NUNCA inventa datos (regla 0025).
 */
export function fallbackVagSensors(ecuAddress: string = '7E0'): IdentifiedKnownSensor[] {
  return loadVagCatalog().map((definition) => ({
    kind: definition.kind,
    code: definition.code,
    ecuAddress,
    label: syntheticLabel(definition.kind, definition.code),
    payloadLength: 0,
    sampleBytes: [],
    identified: true,
    definition
  }));
}
