import { z } from 'zod';
import dtcCatalogJson from './dtc_catalog.json';
import type { Dtc } from '@/core/value_objects/dtc';
import { findImportedDtc } from './dtc_imported_catalog';
import { logZodError } from '@/lib/logger';

/** SPEC 0046 - indicative severity (own criterion; the UI carries a disclaimer). */
export type DtcSeverity = 'low' | 'medium' | 'high' | 'unknown';

const entrySchema = z.object({
  code: z.string().regex(/^[PCBU][0-3][0-9A-F]{3}$/),
  severity: z.enum(['low', 'medium', 'high']),
  description: z.string().min(10)
});
export const dtcCatalogSchema = z.object({
  version: z.literal(1),
  note: z.string(),
  entries: z
    .array(entrySchema)
    .min(1)
    .refine((e) => new Set(e.map((x) => x.code)).size === e.length, 'duplicate DTC code')
});

export interface DtcInfo extends Dtc {
  readonly description: string;
  readonly severity: DtcSeverity;
  /** true if the description comes from the catalog; false if it is the generic subsystem one. */
  readonly known: boolean;
  /** SPEC 0086 RF4: imported text backed by a single source; the UI says so. */
  readonly singleSource?: boolean;
}

let index: Map<string, z.infer<typeof entrySchema>> | null = null;
function catalog(): Map<string, z.infer<typeof entrySchema>> {
  if (!index) {
    const parsed = dtcCatalogSchema.safeParse(dtcCatalogJson);
    if (!parsed.success) {
      logZodError('dtc_catalog', parsed.error, { source: 'dtc_catalog.json' });
      throw parsed.error;
    }
    index = new Map(parsed.data.entries.map((e) => [e.code, e]));
  }
  return index;
}

/** Subsystem by the third character of P0/P2 codes (public J2012 structure), worded here. */
const P_SUBSYSTEM: Readonly<Record<string, string>> = {
  '0': 'control de emisiones y distribución variable',
  '1': 'medición de aire y combustible',
  '2': 'medición de combustible (inyectores) o sobrealimentación',
  '3': 'encendido o fallos de encendido',
  '4': 'control auxiliar de emisiones',
  '5': 'velocidad, ralentí o entradas auxiliares',
  '6': 'centralita o salidas auxiliares',
  '7': 'transmisión',
  '8': 'transmisión',
  '9': 'transmisión',
  A: 'propulsión híbrida',
  B: 'propulsión híbrida',
  C: 'propulsión híbrida'
};
const SYSTEM_NAME: Readonly<Record<Dtc['system'], string>> = {
  P: 'motor y transmisión',
  C: 'chasis',
  B: 'carrocería',
  U: 'red de comunicaciones'
};

function fallbackDescription(dtc: Dtc): string {
  const owner = dtc.generic ? 'Código genérico' : 'Código específico del fabricante';
  if (dtc.system === 'P' && dtc.generic) {
    const sub = P_SUBSYSTEM[dtc.code[2]];
    if (sub) return `${owner} del sistema de ${sub}. Sin descripción detallada en el catálogo.`;
  }
  return `${owner} de ${SYSTEM_NAME[dtc.system]}. Sin descripción detallada en el catálogo.`;
}

/**
 * Description and severity of a DTC; never fails for a valid DTC. Our own entry wins, then the
 * imported generic table, then the Volkswagen group table, only for a car of that group (SPEC 0086).
 */
export function describeDtc(dtc: Dtc, options: { readonly vag?: boolean } = {}): DtcInfo {
  const own = catalog().get(dtc.code);
  if (own) return { ...dtc, description: own.description, severity: own.severity, known: true };
  const imported = findImportedDtc('generic', dtc.code) ?? (options.vag ? findImportedDtc('vag', dtc.code) : null);
  if (!imported) return { ...dtc, description: fallbackDescription(dtc), severity: 'unknown', known: false };
  const { description, severity, singleSource } = imported;
  return { ...dtc, description, severity, known: true, ...(singleSource ? { singleSource } : {}) };
}

/** True if only the Volkswagen group table describes this code, so the car's brand matters. */
export function needsBrand(dtc: Dtc): boolean {
  return !catalog().has(dtc.code) && !findImportedDtc('generic', dtc.code) && findImportedDtc('vag', dtc.code) !== null;
}

export function dtcCatalogSize(): number {
  return catalog().size;
}
