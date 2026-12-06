import { ReadingWindow, type ReadingOutcome, type ReadingWindowSummary } from '@/lib/reading_window';
import { getLogContext } from '@/lib/log_context';
import { logInfo } from '@/lib/logger';

/**
 * SPEC 0064 RF5 — aggregates every readCode outcome into one-minute windows and
 * writes each closed window as ONE log row (tag `readings`), so the bundle shows
 * which values the user saw without a DB write per reading and without timers.
 * A window closes on the first sample after it expires, when the log session
 * changes, and on export (`flushReadingWindow`). Never throws.
 */
const window = new ReadingWindow();
let windowSession: number | null = null;

function emit(summary: ReadingWindowSummary | null, sessionId: number | null): void {
  if (!summary) return;
  logInfo('readings', 'readings window', { ...summary, sessionId });
}

export function sampleReading(key: string, outcome: ReadingOutcome, now: number = Date.now()): void {
  try {
    const sessionId = getLogContext().sessionId;
    if (sessionId !== windowSession) {
      emit(window.flush(), windowSession);
      windowSession = sessionId;
    }
    emit(window.record(key, outcome, now), sessionId);
  } catch {
    /* observability never breaks a read */
  }
}

/** Closes the current window (export calls it so the last minute is not lost). */
export function flushReadingWindow(): void {
  try {
    emit(window.flush(), windowSession);
  } catch {
    /* never throws */
  }
}

/** Compact failure reason: error class, plus the NRC byte for UDS negatives and the text for ELM errors. */
export function failureReason(error: unknown): string {
  if (!(error instanceof Error)) return typeof error;
  const nrc = (error as { errorCode?: unknown }).errorCode;
  if (typeof nrc === 'number') return `${error.name}:0x${nrc.toString(16).toUpperCase().padStart(2, '0')}`;
  if (error.name === 'Elm327Error' || error.name === 'TimeoutError') return `${error.name}:${error.message.slice(0, 40)}`;
  return error.name;
}
