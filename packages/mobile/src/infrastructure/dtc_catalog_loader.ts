import { z } from 'zod';
import dtcCatalogJson from './dtc_catalog.json';
import type { Dtc } from '@/core/value_objects/dtc';
import { logZodError } from '@/lib/logger';

/** SPEC 0046 — gravedad orientativa (criterio propio; la UI lleva descargo de responsabilidad). */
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
  /** true si la descripción viene del catálogo; false si es la genérica del subsistema. */
  readonly known: boolean;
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

/** Subsistema por el tercer carácter de los P0/P2 (estructura pública de J2012), redactado aquí. */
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

/** Descripción y gravedad de un DTC; nunca falla para un DTC válido. */
export function describeDtc(dtc: Dtc): DtcInfo {
  const entry = catalog().get(dtc.code);
  return entry
    ? { ...dtc, description: entry.description, severity: entry.severity, known: true }
    : { ...dtc, description: fallbackDescription(dtc), severity: 'unknown', known: false };
}

export function dtcCatalogSize(): number {
  return catalog().size;
}
