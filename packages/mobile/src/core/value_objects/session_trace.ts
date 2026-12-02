import { z } from 'zod';

/**
 * SPEC 0044 — traza de sesión ELM327 (formato `ddc-trace` v1, JSONL).
 * Línea 1: cabecera. Resto: un frame por línea. `hex` = bytes de cable en hex
 * (el texto ASCII del ELM327 codificado), vacío en eventos open/close/drain.
 */
export const TRACE_FORMAT = 'ddc-trace';
export const TRACE_VERSION = 1;

export const TraceHeaderSchema = z.object({
  format: z.literal(TRACE_FORMAT),
  version: z.literal(TRACE_VERSION),
  startedAt: z.string().nullable(), // ISO; null tras anonimizar
  appVersion: z.string(),
  adapter: z.object({ name: z.string().optional(), address: z.string().optional() }),
  note: z.string()
});

export const TraceFrameSchema = z.object({
  seq: z.number().int().nonnegative(),
  tMs: z.number().nonnegative(),
  dir: z.enum(['tx', 'rx', 'open', 'close', 'drain']),
  hex: z.string().regex(/^([0-9a-f]{2})*$/)
});

export const SessionTraceSchema = z.object({
  header: TraceHeaderSchema,
  frames: z.array(TraceFrameSchema)
});

export type TraceHeader = z.infer<typeof TraceHeaderSchema>;
export type TraceFrame = z.infer<typeof TraceFrameSchema>;
export type SessionTrace = z.infer<typeof SessionTraceSchema>;

/** Parsea JSONL. Lanza (ZodError o SyntaxError) si la traza está malformada o es de otra versión. */
export function parseTraceJsonl(text: string): SessionTrace {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) throw new Error('Empty trace');
  const [head, ...rest] = lines.map((l) => JSON.parse(l) as unknown);
  return SessionTraceSchema.parse({ header: head, frames: rest });
}

export function serializeTraceJsonl(trace: SessionTrace): string {
  return [trace.header, ...trace.frames].map((o) => JSON.stringify(o)).join('\n') + '\n';
}

/** Clave canónica de un comando: ASCII en mayúsculas sin espacios ni CR/LF ("01 0c\r" → "010C"). */
export function normalizeTxHex(hex: string): string {
  return Buffer.from(hex, 'hex').toString('ascii').toUpperCase().replace(/[\s\r\n]/g, '');
}
