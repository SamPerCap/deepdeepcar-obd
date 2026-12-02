import type { StoredLogEntry } from '@/services/log_repository';

/** VIN ISO 3779: 17 caracteres sin I/O/Q, con al menos una letra y un dígito (evita hex largos puros). */
const VIN_RE = /\b(?=[A-HJ-NPR-Z0-9]*[A-HJ-NPR-Z])(?=[A-HJ-NPR-Z0-9]*[0-9])[A-HJ-NPR-Z0-9]{17}\b/g;
const MAC_RE = /\b[0-9A-F]{2}(?::[0-9A-F]{2}){5}\b/gi;
export const MASKED_VIN = 'X'.repeat(17);

export function anonymizeText(text: string): string {
  return text.replace(MAC_RE, '[mac]').replace(VIN_RE, MASKED_VIN);
}

function anonymizeValue(value: unknown): unknown {
  if (typeof value === 'string') return anonymizeText(value);
  if (Array.isArray(value)) return value.map(anonymizeValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, anonymizeValue(v)]));
  }
  return value;
}

/** SPEC 0054 RF8 — copia de los logs sin VIN ni MAC (en message y meta, recursivo). No muta. */
export function anonymizeLogs(logs: readonly StoredLogEntry[]): StoredLogEntry[] {
  return logs.map((l) => ({
    ...l,
    message: anonymizeText(l.message),
    meta: l.meta ? (anonymizeValue(l.meta) as Record<string, unknown>) : undefined
  }));
}
