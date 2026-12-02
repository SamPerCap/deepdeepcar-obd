import { loadVagCatalog } from '@/infrastructure/sensor_catalog_loader';
import { DiscoveredCode, CodeStatus } from '@/core/value_objects/discovered_code';

/** Short code label for the list: PID → 'PID 0C'; DID → 'IDE0093'. */
export function codeLabel(code: DiscoveredCode): string {
  return code.kind === 'PID' ? `PID ${code.id}` : `IDE${code.id}`;
}

/**
 * Sensor name if the DID matches a VAG entry of the bundled catalog (matches the id without
 * prefix with its odxId 'IDE####', same criterion as the legacy catalog deleted in P1-9).
 */
export function sensorNameForCode(code: DiscoveredCode): string | undefined {
  if (code.kind !== 'DID') return undefined;
  const entry = loadVagCatalog().find((d) => d.odxId !== undefined && (d.odxId === `IDE${code.id}` || d.odxId.endsWith(code.id)));
  return entry?.name;
}

/** Readable text of the status chip (plain Spanish, audit U7). */
export const STATUS_LABELS: Record<CodeStatus, string> = {
  SUPPORTED: 'Disponible',
  LOCKED: 'Protegido',
  NEGATIVE: 'Rechazado',
  NOT_SUPPORTED: 'No soportado',
  INCONCLUSIVE: 'Sin respuesta'
};

/** Sampled payload → readable hex: [0x1A, 0xF8] → '1A F8'; empty → '—' (SPEC 0034, RF2). */
export function sampleBytesHex(bytes: readonly number[]): string {
  if (bytes.length === 0) {
    return '—';
  }
  return bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}
