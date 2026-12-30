import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { ENGINE_ECU_ADDRESS } from '@/core/constants/ecu_names';
import { runDidSweep, type DidSweepPorts, type DidSweepResult, type SweepProgressEvent } from '@/application/services/did_sweep_service';
import { SweepPacer, type BusContext } from '@/application/services/did_sweep_pacing';
import { planSweep, type CustomRange, type SweepChunk } from '@/application/services/did_sweep_plan';
import type { SweepChunkRecord } from '@/application/services/did_sweep_record';
import { defaultRangesFor, SWEEP_BACKOFF_MS, SWEEP_DELAY_MS, SWEEP_PACING, SWEEP_SILENT_RUN, type DidRange } from '@/config/did_sweep_ranges';
import { GUEST_MESSAGE, guestReason } from '@/services/car_data_guard';
import { LOCAL_VEHICLE_ID } from '@/config/vehicle';
import { enqueueTransportOp, KEEP_ALIVE_RUNNER, NoActiveSessionError } from '@/services/sensor_reader';
import { handlerFor } from '@/services/ecu_sessions';
import { loadSweepProgress, saveSweepChunk } from '@/services/did_sweep_repository';
import { sweepBurstObserver, type SweepBusMeter } from '@/services/sweep_bus_stats';
import { sweepBusContext } from '@/services/sweep_bus_context';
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

/** SPEC 0071 RF4: options of the paced (bus-sharing) ports. */
export interface SweepPortOptions {
  /** Bus context for the pacer; absent = SPEC 0065 ports (one `live` op per DID, fixed delay). */
  readonly context?: () => BusContext;
  readonly now?: () => number;
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Bus time meter the trip logger reads (default: the app's `sweepBusMeter`). */
  readonly meter?: SweepBusMeter;
}

/**
 * Ports over the live session. With `context` (SPEC 0071) requests go out in bursts that hold the
 * transport mutex at `background` priority (one header/filter switch per burst) and the pacer decides
 * the pause; the lease is an operation of the queue that stays open until `release`.
 */
export function sweepPorts(
  session: VgateStack,
  saveChunk: (r: SweepChunkRecord) => Promise<void> = saveSweepChunk,
  options: SweepPortOptions = {}
): DidSweepPorts {
  const send = (ecu: string, data: Buffer): Promise<Buffer> => (ecu === ENGINE_ECU_ADDRESS ? session.connector.send(data) : session.connector.send(data, ecu));
  const now = options.now ?? (() => Date.now());
  const sleep = options.sleep ?? abortableSleep;
  const base: DidSweepPorts = {
    request: (ecu, data) => enqueueTransportOp(() => send(ecu, data), 'live'),
    sessionOf: (ecu) => (handlerFor(session, ecu, KEEP_ALIVE_RUNNER).sessionState() === 'extended' ? '03' : '01'),
    openExtendedSession: (ecu) => enqueueTransportOp(() => handlerFor(session, ecu, KEEP_ALIVE_RUNNER).retryExtendedSession(), 'interactive'),
    closeExtendedSession: async (ecu) => {
      const handler = handlerFor(session, ecu, KEEP_ALIVE_RUNNER);
      try {
        await enqueueTransportOp(() => handler.closeSession(), 'interactive');
      } catch (error) {
        handler.dispose(); // link lost or 10 01 unanswered: the unit times out by itself
        logWarn('did_sweep', 'unit session not closed', { ecu, ...errorMeta(error) });
      }
    },
    saveChunk,
    sleep,
    now,
    log: (message, meta) => logWarn('did_sweep', message, meta)
  };
  const context = options.context;
  if (!context) return base;
  let endLease: (() => void) | null = null;
  const observer = sweepBurstObserver(options.meter, now);
  const pacer = new SweepPacer(
    {
      context,
      acquire: () =>
        new Promise<void>((granted, failed) => {
          enqueueTransportOp(
            () =>
              new Promise<void>((done) => {
                endLease = done;
                granted();
              }),
            'background'
          ).catch(failed);
        }),
      release: () => {
        const end = endLease;
        endLease = null;
        end?.();
      },
      sleep,
      now,
      onAcquire: observer.acquired,
      onBurst: observer.released
    },
    SWEEP_PACING
  );
  return {
    ...base,
    request: (ecu, data) => pacer.request(() => send(ecu, data)),
    pace: (signal) => pacer.afterProbe(signal),
    release: () => pacer.release()
  };
}

/** Ranges per unit: defaults (unit + common); custom ranges come through `planSweep` options. */
export function sweepRanges(units: readonly string[]): Record<string, DidRange[]> {
  return Object.fromEntries(units.map((u) => [u.toUpperCase(), defaultRangesFor(u)]));
}

export interface StartSweepOptions {
  readonly rescan?: boolean;
  readonly custom?: readonly CustomRange[];
  /** SPEC 0071: who started it (log + messages). */
  readonly origin?: 'user' | 'background';
  /** SPEC 0071 RF2: units whose NO_RESPONSE are recorded instead of ending the run (quiet units). */
  readonly silentExempt?: ReadonlySet<string>;
}

let controller: AbortController | null = null;

export function isDidSweepRunning(): boolean {
  return controller !== null;
}

/** Stops after the in-flight request (pause: «Continuar» resumes). No-op when nothing runs. */
export function cancelDidSweep(reason: 'user' | 'driving' | 'unmount' | 'link' | 'ignition' | 'hold' | 'disabled'): void {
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
  const base = result.silent
    ? 'Exploración en pausa: las centralitas no responden (¿contacto quitado?). Seguirá sola cuando respondan.'
    : result.cancelled
      ? 'Exploración en pausa. Seguirá donde se quedó.'
      : `Exploración terminada: ${result.hits} ${result.hits === 1 ? 'respuesta nueva' : 'respuestas nuevas'}.`;
  return skipped ? `${base} No se pudo explorar con este adaptador: ${skipped}.` : base;
}

/** Resolves once no sweep runs (at once when none does). */
export function didSweepStopped(): Promise<void> {
  return running ?? Promise.resolve();
}

let running: Promise<void> | null = null;

/**
 * Sweep of `units` in the given order (SPEC 0065 RF6 user start; SPEC 0071 background start). Returns null when one is already running. Errors end up in
 * the store message (Spanish), never thrown to the screen.
 */
export async function startDidSweep(units: readonly string[], options: StartSweepOptions = {}): Promise<DidSweepResult | null> {
  if (controller) return null;
  const store = useDidSweepStore.getState();
  const guest = guestReason();
  if (guest) {
    store.finish(GUEST_MESSAGE[guest]);
    return null;
  }
  const own = new AbortController();
  controller = own;
  let markStopped: () => void = () => undefined;
  running = new Promise((resolve) => {
    markStopped = resolve;
  });
  try {
    const session = useDeviceStore.getState().activeSession;
    if (!session) throw new NoActiveSessionError();
    const plan: SweepChunk[] = planSweep(units, sweepRanges(units), await loadSweepProgress(LOCAL_VEHICLE_ID), options);
    store.begin(plan);
    logInfo('did_sweep', 'sweep started', { units: [...units], chunks: plan.length, rescan: options.rescan === true, origin: options.origin ?? 'user' });
    const result = await runDidSweep(sweepPorts(session, saveSweepChunk, { context: sweepBusContext }), plan, {
      vehicleId: LOCAL_VEHICLE_ID,
      delayMs: SWEEP_DELAY_MS,
      backoffMs: SWEEP_BACKOFF_MS,
      signal: own.signal,
      silentRun: SWEEP_SILENT_RUN,
      silentExempt: options.silentExempt,
      onProgress
    });
    logInfo('did_sweep', 'sweep finished', { ...result });
    store.finish(finishedText(result));
    return result;
  } catch (error) {
    logWarn('did_sweep', 'sweep stopped by an error', errorMeta(error));
    store.finish(`${humanizeError(error)} Seguirá donde se quedó.`);
    return null;
  } finally {
    if (controller === own) controller = null;
    running = null;
    markStopped();
  }
}
