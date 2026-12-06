import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import type { CodeKind } from '@/core/value_objects/discovered_code';
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import { catalogKey, isSupportBitmapPid } from '@/core/value_objects/sensor_definition';
import { catalogIndex, loadVagCatalog } from '@/infrastructure/sensor_catalog_loader';
import { codeLabel } from '@/lib/discovered_code_view';
import { ESSENTIAL_REFS } from '@/core/constants/essential_sensors';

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
    // SPEC 0062 RF1: a non-engine code is identified only by an entry of its own unit.
    const definition = index.get(catalogKey(code.kind, code.id, code.ecuAddress));
    out.push(definition ? { ...base, identified: true, definition } : { ...base, identified: false });
  }
  return out;
}

/** SPEC 0062: canonical ref of an identified sensor ('PID:0C', 'DID:2203@714'), what readCode and pins use. */
export function identifiedRef(s: Pick<IdentifiedSensorBase, 'kind' | 'code' | 'ecuAddress'>): string {
  return catalogKey(s.kind, s.code, s.ecuAddress);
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

/**
 * Canonical refs the ECU definitively rejected in discovery: DIDs answered
 * with NRC 0x31 (requestOutOfRange → NOT_SUPPORTED). Protected / inconclusive
 * codes are NOT included: they may still answer in another session.
 */
export function rejectedRefs(discovered: readonly DiscoveredCode[]): Set<string> {
  return new Set(discovered.filter((c) => c.status === 'NOT_SUPPORTED').map((c) => catalogKey(c.kind, c.id, c.ecuAddress)));
}

/**
 * Fallback without a persisted discovery: identities of the essential standard
 * PIDs (no readings). Replaces the VAG HVAC fallback, which this platform's
 * engine ECU does not serve.
 */
export function fallbackEssentialSensors(
  ecuAddress: string = '7E0',
  index: ReadonlyMap<string, SensorDefinition> = catalogIndex()
): IdentifiedKnownSensor[] {
  return ESSENTIAL_REFS.flatMap((ref) => {
    const definition = index.get(ref);
    if (!definition) return [];
    return [
      {
        kind: definition.kind,
        code: definition.code,
        ecuAddress,
        label: syntheticLabel(definition.kind, definition.code),
        payloadLength: 0,
        sampleBytes: [],
        identified: true as const,
        definition
      }
    ];
  });
}
