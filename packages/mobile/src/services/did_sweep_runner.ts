import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { ENGINE_ECU_ADDRESS } from '@/core/constants/ecu_names';
import { runDidSweep, type DidSweepPorts, type DidSweepResult, type SweepProgressEvent } from '@/application/services/did_sweep_service';
import { planSweep, type CustomRange, type SweepChunk } from '@/application/services/did_sweep_plan';
import type { SweepChunkRecord } from '@/application/services/did_sweep_record';
import { defaultRangesFor, SWEEP_BACKOFF_MS, SWEEP_DELAY_MS, type DidRange } from '@/config/did_sweep_ranges';
import { LOCAL_VEHICLE_ID } from '@/config/vehicle';
import { enqueueTransportOp, KEEP_ALIVE_RUNNER, NoActiveSessionError } from '@/services/sensor_reader';
import { handlerFor } from '@/services/ecu_sessions';
import { loadSweepProgress, saveSweepChunk } from '@/services/did_sweep_repository';
import { useDeviceStore } from '@/store/device_store';
import { useDidSweepStore } from '@/store/did_sweep_store';
import { chunkSummaryText, sweepUnitLabel } from '@/lib/did_sweep_format';
import { humanizeError } from '@/lib/humanize_error';
import { errorMeta } from '@/lib/error_meta';
import { logInfo, logWarn } from '@/lib/logger';

/**
 * SPEC 0065 — exploratory DID sweep over the live session. Every request is ONE mutex operation at
 * `live` priority (interactive reads, alerts and TesterPresent get in between); the 10 03 of a unit
 * is one `interactive` op through its handler (the SPEC 0057 path, keep-alive included). Never
 * nests `withTransport`. A link loss rejects the queued request (`cancelPendingTransportOps`) and
 * ends the run; progress is per chunk, so «Continuar» resumes.
 */

/** Resolves after `ms` or as soon as `signal` aborts; the timer never outlives the promise. */
export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done);
  });
}

export function sweepPorts(session: VgateStack, saveChunk: (r: SweepChunkRecord) => Promise<void> = saveSweepChunk): DidSweepPorts {
  return {
    request: (ecu, data) => enqueueTransportOp(() => (ecu === ENGINE_ECU_ADDRESS ? session.connector.send(data) : session.connector.send(data, ecu)), 'live'),
    sessionOf: (ecu) => (handlerFor(session, ecu, KEEP_ALIVE_RUNNER).sessionState() === 'extended' ? '03' : '01'),
    openExtendedSession: (ecu) => enqueueTransportOp(() => handlerFor(session, ecu, KEEP_ALIVE_RUNNER).retryExtendedSession(), 'interactive'),
    saveChunk,
    sleep: abortableSleep,
    now: () => Date.now(),
    log: (message, meta) => logWarn('did_sweep', message, meta)
  };
}

/** Ranges per unit: defaults (unit + common); custom ranges come through `planSweep` options. */
export function sweepRanges(units: readonly string[]): Record<string, DidRange[]> {
  return Object.fromEntries(units.map((u) => [u.toUpperCase(), defaultRangesFor(u)]));
}

export interface StartSweepOptions {
  readonly rescan?: boolean;
  readonly custom?: readonly CustomRange[];
}

let controller: AbortController | null = null;

export function isDidSweepRunning(): boolean {
  return controller !== null;
}

/** Stops after the in-flight request (pause: «Continuar» resumes). No-op when nothing runs. */
export function cancelDidSweep(reason: 'user' | 'driving' | 'unmount'): void {
  if (!controller) return;
  logInfo('did_sweep', 'sweep cancelled', { reason });
  controller.abort();
}

function onProgress(e: SweepProgressEvent): void {
  const store = useDidSweepStore.getState();
  store.progress(e.ecu, { done: e.done, total: e.total, hits: e.hits, currentDid: e.currentDid });
  if (e.chunk) store.addSummary(`${sweepUnitLabel(e.ecu)} · ${chunkSummaryText(e.chunk.start, e.chunk.end, e.chunk.stats)}`);
}

function finishedText(result: DidSweepResult): string {
  const skipped = result.skippedUnits.map(sweepUnitLabel).join(', ');
  const base = result.cancelled
    ? 'Exploración en pausa. Pulsa «Continuar» para seguir donde se quedó.'
    : `Exploración terminada: ${result.hits} ${result.hits === 1 ? 'respuesta nueva' : 'respuestas nuevas'}.`;
  return skipped ? `${base} No se pudo explorar con este adaptador: ${skipped}.` : base;
}

/**
 * User-started sweep of `units` (RF6). Returns null when one is already running. Errors end up in
 * the store message (Spanish), never thrown to the screen.
 */
export async function startDidSweep(units: readonly string[], options: StartSweepOptions = {}): Promise<DidSweepResult | null> {
  if (controller) return null;
  const store = useDidSweepStore.getState();
  const own = new AbortController();
  controller = own;
  try {
    const session = useDeviceStore.getState().activeSession;
    if (!session) throw new NoActiveSessionError();
    const plan: SweepChunk[] = planSweep(units, sweepRanges(units), await loadSweepProgress(LOCAL_VEHICLE_ID), options);
    store.begin(plan);
    logInfo('did_sweep', 'sweep started', { units: [...units], chunks: plan.length, rescan: options.rescan === true });
    const result = await runDidSweep(sweepPorts(session), plan, {
      vehicleId: LOCAL_VEHICLE_ID,
      delayMs: SWEEP_DELAY_MS,
      backoffMs: SWEEP_BACKOFF_MS,
      signal: own.signal,
      onProgress
    });
    logInfo('did_sweep', 'sweep finished', { ...result });
    store.finish(finishedText(result));
    return result;
  } catch (error) {
    logWarn('did_sweep', 'sweep stopped by an error', errorMeta(error));
    store.finish(`${humanizeError(error)} Pulsa «Continuar» para seguir donde se quedó.`);
    return null;
  } finally {
    if (controller === own) controller = null;
  }
}
