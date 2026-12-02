/** SPEC 0054 RF1 — contexto global que el logger fusiona en cada entrada. */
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
