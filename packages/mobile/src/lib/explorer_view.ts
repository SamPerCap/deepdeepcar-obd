import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import type { CodeKind, CodeStatus, DiscoveredCode } from '@/core/value_objects/discovered_code';
import { sensorKey, type SensorDefinition } from '@/core/value_objects/sensor_definition';

/**
 * UI paso 4 — Explorador de PIDs/DIDs. Lógica pura: construcción de filas a
 * partir del discovery persistido, derivación de estados, contadores,
 * búsqueda y filtros. La pantalla solo pinta.
 */

/** De dónde sale la identificación: SAE J1979, catálogo del fabricante (VAG) o ninguno. */
export type ExplorerOrigin = 'sae' | 'oem' | 'unknown';

export type ExplorerFilter = 'all' | 'sae' | 'oem' | 'unknown' | 'favorites';

export interface ExplorerItem {
  /** Clave canónica 'PID:0C' / 'DID:0093' (la misma que usan widget_store y readCodeByRef). */
  readonly key: string;
  readonly kind: CodeKind;
  readonly code: string;
  readonly ecuAddress: string;
  /** Resultado del discovery para este código. */
  readonly support: CodeStatus;
  readonly definition?: SensorDefinition;
  readonly origin: ExplorerOrigin;
  /** 'PID 0C' / 'DID 0093'. */
  readonly label: string;
  readonly name: string;
  readonly description: string;
  readonly sampleBytes: readonly number[];
}

/** Última lectura en vivo de un código; `prevAt` sirve para la frecuencia. */
export type ReadSlot =
  | { readonly ok: true; readonly dto: SensorReadingResponseDTO; readonly at: number; readonly prevAt?: number }
  | { readonly ok: false; readonly unsupported: boolean; readonly at: number }
  | undefined;

/**
 * Tres estados de producto que no son equivalentes, más el de no compatible:
 * - discovered: aparece en el bitmap o en el escaneo, pero aún no ha dado una lectura.
 * - responding: la centralita contesta, pero el valor no es válido (fuera de rango, crudo).
 * - valid: decodificado con el catálogo y dentro de su rango.
 */
export type ExplorerState = 'not_compatible' | 'discovered' | 'responding' | 'valid';

export const STATE_LABELS: Record<ExplorerState, string> = {
  not_compatible: 'No compatible',
  discovered: 'Descubierto, sin leer',
  responding: 'Responde, valor no válido',
  valid: 'Lectura válida'
};

export const STATE_HELP: Record<ExplorerState, string> = {
  not_compatible: 'La centralita dice que no ofrece este dato.',
  discovered: 'La centralita lo anuncia, pero todavía no ha devuelto una lectura.',
  responding: 'La centralita contesta, pero el valor no se puede interpretar o está fuera de su rango.',
  valid: 'El valor se ha decodificado y está dentro de su rango.'
};

export const FILTER_LABELS: Record<ExplorerFilter, string> = {
  all: 'Todos',
  sae: 'SAE',
  oem: 'Fabricante (VAG)',
  unknown: 'Desconocidos',
  favorites: 'Favoritos'
};

export const ORIGIN_LABELS: Record<ExplorerOrigin, string> = {
  sae: 'Estándar SAE J1979',
  oem: 'Fabricante (VAG)',
  unknown: 'No está en el catálogo'
};

function originOf(def: SensorDefinition | undefined): ExplorerOrigin {
  if (!def) return 'unknown';
  return def.source === 'obd_standard' ? 'sae' : 'oem';
}

function describe(def: SensorDefinition | undefined, support: CodeStatus): string {
  if (!def) {
    return support === 'SUPPORTED'
      ? 'La centralita lo ofrece, pero no está en el catálogo: se muestran los bytes en crudo.'
      : 'No está en el catálogo y la centralita no lo ofrece.';
  }
  const scope =
    def.source === 'obd_standard'
      ? 'Dato estándar OBD-II: lo puede dar cualquier coche que lo anuncie.'
      : 'Dato propio del fabricante: solo en coches del grupo VAG.';
  return `${def.category}. ${scope}`;
}

/** Une los códigos descubiertos (todos los estados) con el catálogo unificado. Orden de entrada. */
export function buildExplorerItems(
  codes: readonly DiscoveredCode[],
  index: ReadonlyMap<string, SensorDefinition>
): ExplorerItem[] {
  return codes.map((c) => {
    const key = sensorKey(c.kind, c.id);
    const definition = index.get(key);
    return {
      key,
      kind: c.kind,
      code: c.id,
      ecuAddress: c.ecuAddress,
      support: c.status,
      definition,
      origin: originOf(definition),
      label: `${c.kind} ${c.id}`,
      name: definition?.name ?? 'Dato sin identificar',
      description: describe(definition, c.status),
      sampleBytes: c.sampleBytes ?? []
    };
  });
}

export function deriveState(item: ExplorerItem, slot: ReadSlot): ExplorerState {
  if (item.support !== 'SUPPORTED') return 'not_compatible';
  if (!slot) return 'discovered';
  if (!slot.ok) return slot.unsupported ? 'not_compatible' : 'discovered';
  const { dto } = slot;
  const decoded = item.definition !== undefined && dto.rawHex === undefined && Number.isFinite(dto.value);
  return decoded && dto.withinRange ? 'valid' : 'responding';
}

export interface ExplorerCounts {
  readonly discovered: number;
  readonly available: number;
  readonly notCompatible: number;
}

export function countItems(items: readonly ExplorerItem[], slots: Readonly<Record<string, ReadSlot>>): ExplorerCounts {
  let notCompatible = 0;
  for (const item of items) {
    if (deriveState(item, slots[item.key]) === 'not_compatible') notCompatible += 1;
  }
  return { discovered: items.length, available: items.length - notCompatible, notCompatible };
}

/** Minúsculas, sin tildes y sin separadores, para comparar «PID 0C», «pid:0c» y «0c». */
function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

function compact(text: string): string {
  return normalize(text).replace(/[\s:_-]+/g, '');
}

export function matchesQuery(item: ExplorerItem, query: string): boolean {
  const q = normalize(query.trim());
  if (q === '') return true;
  const qc = compact(q);
  const codes = [item.key, item.label, item.code, item.definition?.odxId ?? ''].map(compact);
  if (codes.some((c) => c.includes(qc))) return true;
  const text = normalize(`${item.name} ${item.description} ${item.definition?.unit ?? ''}`);
  return text.includes(q);
}

export interface ExplorerQuery {
  readonly query: string;
  readonly filter: ExplorerFilter;
  readonly favorites: ReadonlySet<string>;
}

export function filterItems(items: readonly ExplorerItem[], { query, filter, favorites }: ExplorerQuery): ExplorerItem[] {
  return items.filter((item) => {
    if (filter === 'favorites' && !favorites.has(item.key)) return false;
    if ((filter === 'sae' || filter === 'oem' || filter === 'unknown') && item.origin !== filter) return false;
    return matchesQuery(item, query);
  });
}

const BYTE_NAMES = ['A', 'B', 'C', 'D'];

/** Fórmula legible con la unidad de salida. */
export function formulaText(def: SensorDefinition | undefined): string {
  if (!def) return 'Sin fórmula: se muestran los bytes en crudo';
  const unit = def.unit ? ` → ${def.unit}` : '';
  const d = def.decode;
  switch (d.type) {
    case 'BYTES_LINEAR': {
      const names = BYTE_NAMES.slice(0, d.bytes);
      const raw = names.length === 1 ? 'A' : `(${names.map((n, i) => (i < names.length - 1 ? `${n}·${256 ** (names.length - 1 - i)}` : n)).join('+')})`;
      return `${raw} × ${d.mul} / ${d.div} + ${d.offset}${unit}`;
    }
    case 'LINEAR':
      return `A × ${d.scale} + ${d.offset}${unit}`;
    case 'BITFIELD':
      return `bit ${d.bitPosition} del byte A (sí/no)`;
  }
}

/** Frecuencia observada entre las dos últimas lecturas correctas. */
export function updateRateText(slot: ReadSlot): string {
  if (!slot || !slot.ok) return 'Sin lecturas todavía';
  if (slot.prevAt === undefined) return 'Una lectura';
  const seconds = (slot.at - slot.prevAt) / 1000;
  return `cada ${seconds.toFixed(1).replace('.', ',')} s`;
}

/** Valor actual para la lista y la ficha. */
export function valueText(item: ExplorerItem, slot: ReadSlot): string {
  if (!slot || !slot.ok) return '—';
  const { dto } = slot;
  if (dto.rawHex !== undefined) return dto.rawHex.replace(/(..)(?=.)/g, '$1 ');
  const decimals = item.definition?.decimals ?? 2;
  return `${dto.value.toFixed(decimals)}${dto.unit ? ` ${dto.unit}` : ''}`;
}
