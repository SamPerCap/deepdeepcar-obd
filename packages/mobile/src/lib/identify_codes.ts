import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import type { CodeKind } from '@/core/value_objects/discovered_code';
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import { isSupportBitmapPid, sensorKey } from '@/core/value_objects/sensor_definition';
import { catalogIndex, loadVagCatalog } from '@/infrastructure/sensor_catalog_loader';
import { codeLabel } from '@/lib/discovered_code_view';

/** Common fields of an identified entry (RF4). */
export interface IdentifiedSensorBase {
  readonly kind: CodeKind;
  readonly code: string;
  readonly ecuAddress: string;
  /** Existing technical label: 'PID 0C' / 'IDE0093' (codeLabel). */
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
 * Matches the discovered codes against the bundled catalog (RF4).
 * Pure and IO-free: callers pass it the discovery_repository rows;
 * `index` is injectable for tests (by default, the real catalog index).
 * Only status 'SUPPORTED' produces an entry; the input order is preserved.
 */
export function identifyCodes(
  discovered: readonly DiscoveredCode[],
  index: ReadonlyMap<string, SensorDefinition> = catalogIndex()
): IdentifiedSensor[] {
  const out: IdentifiedSensor[] = [];
  for (const code of discovered) {
    if (code.status !== 'SUPPORTED' || isSupportBitmapPid(code.kind, code.id)) {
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

/** Type guard for narrowing in screens (SPEC 0034). */
export function isIdentified(s: IdentifiedSensor): s is IdentifiedKnownSensor {
  return s.identified;
}

/** Technical label without DiscoveredCode (same format as codeLabel: 'PID 0C' / 'IDE0093'). */
function syntheticLabel(kind: CodeKind, code: string): string {
  return kind === 'PID' ? `PID ${code}` : `IDE${code}`;
}

/**
 * RF1 fallback (SPEC 0034): the curated VAG catalog as synthetic
 * identified sensors when there is no persisted discovery.
 * Identities, not readings: payloadLength 0 and sampleBytes [] — the curated
 * catalog NEVER invents data (rule 0025).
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
