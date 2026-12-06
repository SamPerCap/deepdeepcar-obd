import type { StoredLogEntry } from '@/services/log_repository';

/**
 * ISO 3779 VIN: 17 characters without I/O/Q, with at least one digit and at least one letter
 * outside A-F. Requiring a non-hex letter keeps ELM327 frames of exactly 17 hex characters
 * (e.g. the 0100 bitmap reply `7E8064100BE3EB813`) from being masked as a VIN; real VINs carry
 * one in the WMI (SEAT `VSS`, VW `WVW`).
 */
const VIN_RE = /\b(?=[A-HJ-NPR-Z0-9]*[G-HJ-NPR-Z])(?=[A-HJ-NPR-Z0-9]*[0-9])[A-HJ-NPR-Z0-9]{17}\b/g;
const MAC_RE = /\b[0-9A-F]{2}(?::[0-9A-F]{2}){5}\b/gi;
export const MASKED_VIN = 'X'.repeat(17);

export function anonymizeText(text: string): string {
  return text.replace(MAC_RE, '[mac]').replace(VIN_RE, MASKED_VIN);
}

/** Recursive copy of any JSON-like value with VIN/MAC masked in every string (SPEC 0064: bundle context). */
export function anonymizeValue(value: unknown): unknown {
  if (typeof value === 'string') return anonymizeText(value);
  if (Array.isArray(value)) return value.map(anonymizeValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, anonymizeValue(v)]));
  }
  return value;
}

/** SPEC 0054 RF8 — copy of the logs without VIN or MAC (in message and meta, recursive). Does not mutate. */
export function anonymizeLogs(logs: readonly StoredLogEntry[]): StoredLogEntry[] {
  return logs.map((l) => ({
    ...l,
    message: anonymizeText(l.message),
    meta: l.meta ? (anonymizeValue(l.meta) as Record<string, unknown>) : undefined
  }));
}
