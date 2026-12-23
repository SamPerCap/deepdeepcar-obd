import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import {
  isProtectedSupport,
  isSessionNrc,
  NRC_CONDITIONS_NOT_CORRECT,
  type CodeKind,
  type CodeStatus,
  type DiscoveredCode
} from '@/core/value_objects/discovered_code';
import { catalogKey, isSupportBitmapPid, type SensorDefinition } from '@/core/value_objects/sensor_definition';
import type { VagCandidate } from '@/core/value_objects/vag_candidate';
import { ecuName } from '@/core/constants/ecu_names';
import { sensorSearchText } from '@/lib/sensor_meaning';
import { matchesSearch } from '@/lib/sensor_search';
import { readingText } from '@/lib/sensor_value_format';

/**
 * UI step 4 — PID/DID Explorer. Pure logic: building rows from
 * the persisted discovery, state derivation, counters,
 * search and filters. The screen only paints.
 */

/** Where the identification comes from: SAE J1979, manufacturer catalog (VAG) or none. */
export type ExplorerOrigin = 'sae' | 'oem' | 'unknown';

export type ExplorerFilter = 'all' | 'sae' | 'oem' | 'unknown' | 'protected' | 'favorites';

export interface ExplorerItem {
  /**
   * Canonical key 'PID:0C' / 'DID:0093' (the same one used by widget_store and readCodeByRef).
   * SPEC 0057: codes of an ECU other than the engine carry its address: 'DID:0030@7E1'.
   */
  readonly key: string;
  readonly kind: CodeKind;
  readonly code: string;
  readonly ecuAddress: string;
  /** SPEC 0057: human ECU name («Motor», «Cambio», «Centralita 7E2»). */
  readonly ecuName: string;
  /** Discovery result for this code. */
  readonly support: CodeStatus;
  /** NRC of a LOCKED/NEGATIVE discovery answer. */
  readonly nrc?: number;
  readonly definition?: SensorDefinition;
  /** SPEC 0085: unconfirmed or rejected formula of a supported code without a definition. */
  readonly candidate?: VagCandidate;
  readonly origin: ExplorerOrigin;
  /** 'PID 0C' / 'DID 0093'. */
  readonly label: string;
  readonly name: string;
  readonly description: string;
  readonly sampleBytes: readonly number[];
}

/** Last live reading of a code; `prevAt` is used for the update rate. */
export type ReadSlot =
  | { readonly ok: true; readonly dto: SensorReadingResponseDTO; readonly at: number; readonly prevAt?: number }
  | { readonly ok: false; readonly unsupported: boolean; readonly at: number }
  | undefined;

/**
 * Three product states that are not equivalent, plus the not-compatible one:
 * - discovered: appears in the bitmap or in the scan, but has not yielded a reading yet.
 * - responding: the ECU answers, but the value is not valid (out of range, raw).
 * - valid: decoded with the catalog and within its range.
 */
export type ExplorerState = 'not_compatible' | 'protected' | 'discovered' | 'responding' | 'valid';

export const STATE_LABELS: Record<ExplorerState, string> = {
  not_compatible: 'No compatible',
  protected: 'Protegido',
  discovered: 'Descubierto, sin leer',
  responding: 'Responde, valor no válido',
  valid: 'Lectura válida'
};

export const STATE_HELP: Record<ExplorerState, string> = {
  not_compatible: 'La centralita dice que no ofrece este dato.',
  protected: 'La centralita tiene este dato, pero no lo entrega sin un permiso o una sesión especial.',
  discovered: 'La centralita lo anuncia, pero todavía no ha devuelto una lectura.',
  responding: 'La centralita contesta, pero el valor no se puede interpretar o está fuera de su rango.',
  valid: 'El valor se ha decodificado y está dentro de su rango.'
};

export const FILTER_LABELS: Record<ExplorerFilter, string> = {
  all: 'Todos',
  sae: 'SAE',
  oem: 'Fabricante (VAG)',
  unknown: 'Desconocidos',
  protected: 'Protegidos',
  favorites: 'Fijados'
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

const OBDB_CREDIT = 'Datos de OBDb (github.com/OBDb), CC BY-SA 4.0.';

function describe(def: SensorDefinition | undefined, support: CodeStatus, candidate?: VagCandidate): string {
  if (!def) {
    if (candidate?.state === 'probable') {
      return `Interpretación probable, sin confirmar en este coche: la fórmula viene de otros coches del grupo VAG y el valor puede ser falso. ${candidate.reason}\n${OBDB_CREDIT}`;
    }
    if (candidate?.state === 'rejected') {
      return `No se sabe qué es: se muestran los bytes en crudo. Una fórmula de otros coches del grupo VAG se ha descartado. ${candidate.reason}\n${OBDB_CREDIT}`;
    }
    return support === 'SUPPORTED'
      ? 'La centralita lo ofrece, pero no está en el catálogo: se muestran los bytes en crudo.'
      : 'No está en el catálogo y la centralita no lo ofrece.';
  }
  const scope =
    def.source === 'obd_standard'
      ? 'Dato estándar OBD-II: lo puede dar cualquier coche que lo anuncie.'
      : def.source === 'obdb'
        ? // SPEC 0059: CC BY-SA 4.0 attribution travels with the data it describes.
          'Dato propio del fabricante: solo en coches del grupo VAG. Datos de OBDb (github.com/OBDb/Seat-Ibiza), CC BY-SA 4.0.'
        : def.source === 'obdb_vag'
          ? `Dato propio del fabricante: solo en coches del grupo VAG. Fórmula de otros coches del grupo, comprobada en este. ${OBDB_CREDIT}`
          : 'Dato propio del fabricante: solo en coches del grupo VAG.';
  return `${def.summary}\n${def.category}. ${scope}`;
}

/** Merges the discovered codes (all states) with the unified catalog. Input order; support bitmaps (PID 20, 40...) are not sensors. */
export function buildExplorerItems(
  codes: readonly DiscoveredCode[],
  index: ReadonlyMap<string, SensorDefinition>,
  candidates: ReadonlyMap<string, VagCandidate> = new Map()
): ExplorerItem[] {
  return codes.filter((c) => !isSupportBitmapPid(c.kind, c.id)).map((c) => {
    // SPEC 0062 RF1: the key carries the unit, so a DID is only identified by an entry of its own unit.
    const key = catalogKey(c.kind, c.id, c.ecuAddress);
    const definition = index.get(key);
    const candidate = !definition && c.status === 'SUPPORTED' ? candidates.get(key) : undefined;
    return {
      key,
      kind: c.kind,
      code: c.id,
      ecuAddress: c.ecuAddress,
      ecuName: ecuName(c.ecuAddress),
      support: c.status,
      nrc: c.nrc,
      definition,
      candidate,
      origin: originOf(definition),
      label: `${c.kind} ${c.id}`,
      name: definition?.name ?? (candidate?.state === 'probable' ? `${candidate.name} (sin confirmar)` : 'Dato sin identificar'),
      description: describe(definition, c.status, candidate),
      sampleBytes: c.sampleBytes ?? []
    };
  });
}

export { isProtectedSupport };

/** Plain-Spanish reason why a code is not available; null when discovery reported it as supported. */
export function supportExplanation(item: Pick<ExplorerItem, 'support' | 'nrc'>): string | null {
  const { support, nrc } = item;
  if (support === 'SUPPORTED') return null;
  if (support === 'NOT_SUPPORTED') return 'La centralita no ofrece este dato.';
  if (support === 'INCONCLUSIVE') return 'La centralita no ha contestado a esta petición.';
  if (support === 'LOCKED') {
    return 'Protegido por acceso de seguridad del fabricante. La app no lo desbloquea: requiere una clave propia de cada marca.';
  }
  if (isSessionNrc(nrc)) {
    return 'Solo se entrega en una sesión especial de diagnóstico. Prueba «Reintentar en sesión extendida».';
  }
  if (nrc === NRC_CONDITIONS_NOT_CORRECT) {
    return 'La centralita pone condiciones para darlo (por ejemplo, motor parado o en marcha). Prueba «Reintentar en sesión extendida».';
  }
  const hex = (nrc ?? 0).toString(16).toUpperCase().padStart(2, '0');
  return `La centralita rechaza la petición (código 0x${hex}).`;
}

export function deriveState(item: ExplorerItem, slot: ReadSlot): ExplorerState {
  if (item.support !== 'SUPPORTED') return isProtectedSupport(item.support, item.nrc) ? 'protected' : 'not_compatible';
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
  /** SPEC 0057: withheld by the ECU (see isProtectedSupport). */
  readonly protected: number;
}

export function countItems(items: readonly ExplorerItem[], slots: Readonly<Record<string, ReadSlot>>): ExplorerCounts {
  let notCompatible = 0;
  let protectedCount = 0;
  for (const item of items) {
    const state = deriveState(item, slots[item.key]);
    if (state === 'not_compatible') notCompatible += 1;
    else if (state === 'protected') protectedCount += 1;
  }
  return {
    discovered: items.length,
    available: items.length - notCompatible - protectedCount,
    notCompatible,
    protected: protectedCount
  };
}

/**
 * SPEC 0068 RF1: same matcher as «En vivo» (lib/sensor_search.ts): codes without separators, or
 * every word in the names, description, unit or control-unit name («cuadro», «ABS»).
 */
export function matchesQuery(item: ExplorerItem, query: string): boolean {
  const names = item.definition ? sensorSearchText(item.definition) : item.name;
  return matchesSearch(
    {
      codes: [item.key, item.label, item.code, item.definition?.odxId ?? ''],
      texts: [names, item.description, item.definition?.unit ?? '', item.ecuName]
    },
    query
  );
}

export interface ExplorerQuery {
  readonly query: string;
  readonly filter: ExplorerFilter;
  readonly favorites: ReadonlySet<string>;
}

export function filterItems(items: readonly ExplorerItem[], { query, filter, favorites }: ExplorerQuery): ExplorerItem[] {
  return items.filter((item) => {
    if (filter === 'favorites' && !favorites.has(item.key)) return false;
    if (filter === 'protected' && !isProtectedSupport(item.support, item.nrc)) return false;
    if ((filter === 'sae' || filter === 'oem' || filter === 'unknown') && item.origin !== filter) return false;
    return matchesQuery(item, query);
  });
}

const BYTE_NAMES = ['A', 'B', 'C', 'D'];

/** Readable formula with the output unit. */
export function formulaText(def: Pick<SensorDefinition, 'unit' | 'decode'> | undefined): string {
  if (!def) return 'Sin fórmula: se muestran los bytes en crudo';
  const unit = def.unit ? ` → ${def.unit}` : '';
  const d = def.decode;
  switch (d.type) {
    case 'BYTES_LINEAR': {
      const names = BYTE_NAMES.slice(0, d.bytes);
      const raw = names.length === 1 ? 'A' : `(${names.map((n, i) => (i < names.length - 1 ? `${n}·${256 ** (names.length - 1 - i)}` : n)).join('+')})`;
      const signed = d.signed === true ? ' (con signo)' : '';
      return `${raw}${signed} × ${d.mul} / ${d.div} + ${d.offset}${unit}`;
    }
    case 'LINEAR':
      return `A × ${d.scale} + ${d.offset}${unit}`;
    case 'BITFIELD':
      return `bit ${d.bitPosition} del byte A (sí/no)`;
  }
}

/** Frequency observed between the last two correct readings. */
export function updateRateText(slot: ReadSlot): string {
  if (!slot || !slot.ok) return 'Sin lecturas todavía';
  if (slot.prevAt === undefined) return 'Una lectura';
  const seconds = (slot.at - slot.prevAt) / 1000;
  return `cada ${seconds.toFixed(1).replace('.', ',')} s`;
}

/** Current value for the list and the detail card. */
export function valueText(item: ExplorerItem, slot: ReadSlot): string {
  if (!slot || !slot.ok) return '—';
  const { dto } = slot;
  if (dto.rawHex !== undefined) return dto.rawHex.replace(/(..)(?=.)/g, '$1 ');
  // SPEC 0068: state/bits/value entries read as words or grouped numbers («3ª», «48.213 km»).
  if (item.definition) return readingText(item.definition, dto.value);
  return `${dto.value.toFixed(2)}${dto.unit ? ` ${dto.unit}` : ''}`;
}
