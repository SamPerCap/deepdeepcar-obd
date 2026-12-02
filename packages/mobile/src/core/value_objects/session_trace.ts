import { z } from 'zod';

/**
 * SPEC 0044 — ELM327 session trace (`ddc-trace` v1 format, JSONL).
 * Line 1: header. Rest: one frame per line. `hex` = wire bytes in hex
 * (the encoded ELM327 ASCII text), empty on open/close/drain events.
 */
export const TRACE_FORMAT = 'ddc-trace';
export const TRACE_VERSION = 1;

export const TraceHeaderSchema = z.object({
  format: z.literal(TRACE_FORMAT),
  version: z.literal(TRACE_VERSION),
  startedAt: z.string().nullable(), // ISO; null after anonymising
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

/** Parses JSONL. Throws (ZodError or SyntaxError) if the trace is malformed or from another version. */
export function parseTraceJsonl(text: string): SessionTrace {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) throw new Error('Empty trace');
  const [head, ...rest] = lines.map((l) => JSON.parse(l) as unknown);
  return SessionTraceSchema.parse({ header: head, frames: rest });
}

export function serializeTraceJsonl(trace: SessionTrace): string {
  return [trace.header, ...trace.frames].map((o) => JSON.stringify(o)).join('\n') + '\n';
}

/** Canonical key of a command: uppercase ASCII without spaces or CR/LF ("01 0c\r" → "010C"). */
export function normalizeTxHex(hex: string): string {
  return Buffer.from(hex, 'hex').toString('ascii').toUpperCase().replace(/[\s\r\n]/g, '');
}
