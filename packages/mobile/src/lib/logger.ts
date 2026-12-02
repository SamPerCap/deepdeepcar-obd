import { enqueueLog, type LogEntry, type LogLevel } from '@/services/log_repository';
import { getLogContext } from '@/lib/log_context';
export { errorMeta } from '@/lib/error_meta';

export type { LogEntry, LogLevel }; // re-export for consumers

declare const __DEV__: boolean;

/** Shared core: builds the entry (with the session context, SPEC 0054 RF1), mirrors it to
 *  console if __DEV__, and fires persistence WITHOUT awaiting or propagating. NEVER throws. */
function emit(level: LogLevel, tag: string, message: string, meta?: Record<string, unknown>): void {
  try {
    const ctx = getLogContext();
    const merged: Record<string, unknown> = { sessionId: ctx.sessionId, connection: ctx.connection, ...meta };
    const entry: LogEntry = { level, tag, message, meta: merged, timestamp: Date.now() };
    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      // eslint-disable-next-line no-console
      console[level === 'debug' ? 'log' : level](`[${tag}] ${message}`, merged);
    }
    enqueueLog(entry); // batched queue (R1); never rethrows
  } catch {
    /* the logger can never be the cause of a crash (NFR) */
  }
}

export function logDebug(tag: string, message: string, meta?: Record<string, unknown>): void {
  emit('debug', tag, message, meta);
}
export function logInfo(tag: string, message: string, meta?: Record<string, unknown>): void {
  emit('info', tag, message, meta);
}
export function logWarn(tag: string, message: string, meta?: Record<string, unknown>): void {
  emit('warn', tag, message, meta);
}
export function logError(tag: string, message: string, meta?: Record<string, unknown>): void {
  emit('error', tag, message, meta);
}

interface ZodLikeError {
  issues: ReadonlyArray<{ path: ReadonlyArray<string | number>; message: string }>;
}

/** SPEC 0054 RF5 — summarizes a zod rejection (max 10 issues) with the context of who was validating. */
export function logZodError(tag: string, error: unknown, context: Record<string, unknown> = {}): void {
  const issues = (error as ZodLikeError)?.issues;
  const summary = Array.isArray(issues)
    ? issues.slice(0, 10).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
    : [String(error)];
  emit('error', tag, 'schema validation failed', { ...context, issues: summary, issueCount: issues?.length ?? 1 });
}

/** Explainable diagnostic decision (SPEC 0054 RF6): rule, measured value, threshold and result. */
export interface DiagnosticDecision {
  rule: string;
  measured: number | string | boolean | null;
  threshold: number | string | boolean | null;
  result: string;
  unit?: string;
  [extra: string]: unknown;
}

export function logDecision(tag: string, decision: DiagnosticDecision): void {
  emit('info', tag, `decision ${decision.rule}: ${decision.result}`, { ...decision });
}
