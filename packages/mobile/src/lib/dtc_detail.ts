import type { ReportedDtc } from '@/application/services/dtc_service';
import { udsFailureTypeText } from '@/lib/failure_type';

/** SPEC 0086 RF4: shown under a text that only one source backs. */
export const SINGLE_SOURCE_NOTE = 'Descripción de una sola fuente: puede no ser exacta.';

/** Description of a fault row, with its UDS failure type and the single-source note. */
export function dtcDetailText(d: Pick<ReportedDtc, 'description' | 'udsCode' | 'singleSource'>): string {
  const failure = udsFailureTypeText(d.udsCode);
  return [d.description, failure ? `Tipo de fallo: ${failure}.` : null, d.singleSource ? SINGLE_SOURCE_NOTE : null]
    .filter(Boolean)
    .join(' ');
}
