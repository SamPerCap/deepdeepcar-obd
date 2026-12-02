import { loadVagCatalog } from '@/infrastructure/sensor_catalog_loader';
import { DiscoveredCode, CodeStatus } from '@/core/value_objects/discovered_code';

/** Etiqueta corta del código para la lista: PID → 'PID 0C'; DID → 'IDE0093'. */
export function codeLabel(code: DiscoveredCode): string {
  return code.kind === 'PID' ? `PID ${code.id}` : `IDE${code.id}`;
}

/**
 * Nombre del sensor si el DID coincide con una entrada VAG del catálogo empaquetado (cruza el id
 * sin prefijo con su odxId 'IDE####', mismo criterio que el catálogo legado borrado en P1-9).
 */
export function sensorNameForCode(code: DiscoveredCode): string | undefined {
  if (code.kind !== 'DID') return undefined;
  const entry = loadVagCatalog().find((d) => d.odxId !== undefined && (d.odxId === `IDE${code.id}` || d.odxId.endsWith(code.id)));
  return entry?.name;
}

/** Texto legible del chip de estado (español llano, auditoría U7). */
export const STATUS_LABELS: Record<CodeStatus, string> = {
  SUPPORTED: 'Disponible',
  LOCKED: 'Protegido',
  NEGATIVE: 'Rechazado',
  NOT_SUPPORTED: 'No soportado',
  INCONCLUSIVE: 'Sin respuesta'
};

/** Payload muestreado → hex legible: [0x1A, 0xF8] → '1A F8'; vacío → '—' (SPEC 0034, RF2). */
export function sampleBytesHex(bytes: readonly number[]): string {
  if (bytes.length === 0) {
    return '—';
  }
  return bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}
