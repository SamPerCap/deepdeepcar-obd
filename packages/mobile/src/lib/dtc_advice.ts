import type { DtcSeverity } from '@/infrastructure/dtc_catalog_loader';
import type { DtcStatus } from '@/core/value_objects/dtc';

/** Auditoría P1-19 — DTC con «qué hago ahora»: orden, resumen y consejo en lenguaje llano. */
interface DtcLike {
  readonly code: string;
  readonly severity: DtcSeverity;
  readonly status: DtcStatus;
}

const ORDER: readonly DtcSeverity[] = ['high', 'medium', 'unknown', 'low'];

/** Más grave primero; a igual gravedad, confirmadas antes que pendientes. No muta la entrada. */
export function sortDtcs<T extends DtcLike>(dtcs: readonly T[]): T[] {
  return [...dtcs].sort(
    (a, b) =>
      ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity) ||
      Number(a.status === 'pending') - Number(b.status === 'pending')
  );
}

const WORDS: Readonly<Record<DtcSeverity, readonly [string, string]>> = {
  high: ['grave', 'graves'],
  medium: ['moderada', 'moderadas'],
  unknown: ['sin clasificar', 'sin clasificar'],
  low: ['leve', 'leves']
};

/** «1 avería grave · 2 leves». */
export function dtcSummary(dtcs: readonly DtcLike[]): string {
  if (dtcs.length === 0) return 'Sin averías';
  return ORDER.map((s) => [s, dtcs.filter((x) => x.severity === s).length] as const)
    .filter(([, n]) => n > 0)
    .map(([s, n], i) => {
      const word = WORDS[s][n === 1 ? 0 : 1];
      return i === 0 ? `${n} ${n === 1 ? 'avería' : 'averías'} ${word}` : `${n} ${word}`;
    })
    .join(' · ');
}

const NEXT_STEP: Readonly<Record<DtcSeverity, string>> = {
  high: 'Para en cuanto sea seguro y no sigas circulando: llévalo a un taller o pide asistencia.',
  medium: 'Puedes circular con precaución; pide cita en el taller esta semana.',
  unknown: 'No sabemos cómo de grave es: consúltalo en un taller y enséñales el código.',
  low: 'No es urgente: coméntalo en el próximo mantenimiento.'
};

/** Qué hacer ahora, según la avería más grave. */
export function dtcNextStep(dtcs: readonly DtcLike[]): string {
  if (dtcs.length === 0) return 'No hay nada que hacer ahora.';
  const worst = sortDtcs(dtcs)[0];
  const pendingNote = dtcs.every((x) => x.status === 'pending')
    ? ' Por ahora está pendiente: la centralita la ha visto una vez y aún no la ha confirmado.'
    : '';
  return NEXT_STEP[worst.severity] + pendingNote;
}

export const DTC_GLOSSARY = {
  confirmada: 'Confirmada: la avería se ha repetido y la centralita la ha guardado.',
  pendiente: 'Pendiente: se ha detectado una vez; si se repite, pasará a confirmada.',
  testigo: 'Testigo de motor (MIL): la luz naranja del cuadro. Si parpadea, para el coche.',
  freezeFrame: 'Foto del momento (freeze frame): cómo iba el motor cuando se registró la avería.'
} as const;
