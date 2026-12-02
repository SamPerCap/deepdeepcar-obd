/** SPEC 0054 RF1 — global context that the logger merges into every entry. */
export type ConnectionPhase = 'idle' | 'connecting' | 'connected' | 'error';

export interface LogContext {
  sessionId: number | null;
  connection: ConnectionPhase;
}

let context: LogContext = { sessionId: null, connection: 'idle' };

export function setLogContext(patch: Partial<LogContext>): void {
  context = { ...context, ...patch };
}

export function getLogContext(): Readonly<LogContext> {
  return context;
}

export function resetLogContext(): void {
  context = { sessionId: null, connection: 'idle' };
}
