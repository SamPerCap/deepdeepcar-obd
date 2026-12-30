import { orderSweepUnits, planSweep, plannedRequests, type CustomRange, type SweepProgress } from '@/application/services/did_sweep_plan';
import type { DidSweepResult } from '@/application/services/did_sweep_service';
import { SWEEP_SILENT_RETRY_MS, SWEEP_START_DELAY_MS } from '@/config/did_sweep_ranges';
import { guestReason } from '@/services/car_data_guard';
import { LOCAL_VEHICLE_ID } from '@/config/vehicle';
import { cancelDidSweep, didSweepStopped, isDidSweepRunning, startDidSweep, sweepRanges, type StartSweepOptions } from '@/services/did_sweep_runner';
import { loadSweepExport, loadSweepProgress } from '@/services/did_sweep_repository';
import { getSweepBackgroundEnabled, getSweepOrder, setSweepBackgroundEnabled } from '@/services/did_sweep_settings';
import { loadUnitIdentifications } from '@/services/unit_identification_repository';
import { ENGINE_ECU_ADDRESS } from '@/core/constants/ecu_names';
import { useDeviceStore } from '@/store/device_store';
import { useDidSweepStore, type SweepPauseReason } from '@/store/did_sweep_store';
import { errorMeta } from '@/lib/error_meta';
import { logInfo, logWarn } from '@/lib/logger';

/**
 * SPEC 0071 RF1/RF3 — the exploratory DID sweep as a background job: it starts by itself a few
 * seconds after every connection (setting on, ECU answering, no hold, work pending), stops on link
 * loss / ignition off / hold / setting off, and the next connection resumes from `done_until`.
 * One timer at most; `installBackgroundSweep` returns the cleanup (App.tsx).
 */
export interface BackgroundSweepDeps {
  start(units: readonly string[], options: StartSweepOptions): Promise<DidSweepResult | null>;
  cancel(reason: Parameters<typeof cancelDidSweep>[0]): void;
  stopped(): Promise<void>;
  isRunning(): boolean;
  presentUnits(): Promise<string[]>;
  loadProgress(): Promise<SweepProgress[]>;
  isEnabled(): Promise<boolean>;
  getOrder(): Promise<string[]>;
  refreshOverview(): Promise<void>;
  readonly startDelayMs: number;
  readonly silentRetryMs: number;
}

/** Engine + every unit with an identification card (same as `health_actions.presentUnits`, no screen imports). */
async function presentUnits(): Promise<string[]> {
  const cards = await loadUnitIdentifications(LOCAL_VEHICLE_ID);
  const others = cards.map((c) => c.ecuAddress.toUpperCase()).filter((e) => e !== ENGINE_ECU_ADDRESS);
  return [ENGINE_ECU_ADDRESS, ...[...new Set(others)].sort()];
}

/** RF6: reloads what the progress view shows (never throws). */
export async function refreshSweepOverview(): Promise<void> {
  try {
    const [present, data, order, enabled] = await Promise.all([presentUnits(), loadSweepExport(LOCAL_VEHICLE_ID), getSweepOrder(), getSweepBackgroundEnabled()]);
    useDidSweepStore.getState().setOverview({
      present,
      progress: data.runs,
      hits: data.hits.map((h) => ({ ecu: h.ecu, did: h.did, hex: h.hex, session: h.session })),
      order,
      enabled
    });
  } catch (error) {
    logWarn('did_sweep', 'sweep overview not loaded', errorMeta(error));
  }
}

const DEFAULT_DEPS: BackgroundSweepDeps = {
  start: startDidSweep,
  cancel: cancelDidSweep,
  stopped: didSweepStopped,
  isRunning: isDidSweepRunning,
  presentUnits,
  loadProgress: () => loadSweepProgress(LOCAL_VEHICLE_ID),
  isEnabled: getSweepBackgroundEnabled,
  getOrder: getSweepOrder,
  refreshOverview: refreshSweepOverview,
  startDelayMs: SWEEP_START_DELAY_MS,
  silentRetryMs: SWEEP_SILENT_RETRY_MS
};

let deps: BackgroundSweepDeps = DEFAULT_DEPS;
let installed = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let holds = 0;
let userPaused = false;
let starting = false;
/**
 * RF2, per connection: a unit that went silent is moved to the end (deferred); if it goes silent again
 * after another unit answered in between, it is a quiet unit, not ignition off: its NO_RESPONSE are
 * then recorded (exempt) so it cannot block the sweep forever.
 */
let deferred = new Map<string, boolean>(); // ecu → another unit answered since it went silent
let exempt = new Set<string>();
/** Retry when other units are still pending after a silent one. */
const DEFERRED_RETRY_MS = 1000;

function resetConnectionState(): void {
  deferred = new Map();
  exempt = new Set();
}

/** RF2: bookkeeping of one finished run; returns the delay of the next start (null = none). */
function afterRun(result: DidSweepResult | null): number | null {
  if (!result) return null;
  const answered = result.answeredUnits ?? [];
  for (const ecu of deferred.keys()) if (answered.some((u) => u !== ecu)) deferred.set(ecu, true);
  if (!result.silent) return null;
  if (!result.silentEcu) return deps.silentRetryMs;
  const ecu = result.silentEcu;
  if (deferred.get(ecu) === true) {
    deferred.delete(ecu);
    exempt.add(ecu);
    logInfo('did_sweep', 'quiet unit: its unanswered DIDs are recorded from now on', { ecu });
    return DEFERRED_RETRY_MS;
  }
  const first = !deferred.has(ecu);
  deferred.set(ecu, false);
  return first ? DEFERRED_RETRY_MS : deps.silentRetryMs;
}

const setReason = (reason: SweepPauseReason): void => useDidSweepStore.getState().setPauseReason(reason);

function clearTimer(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
}

function schedule(ms: number): void {
  clearTimer();
  if (!installed) return;
  timer = setTimeout(() => {
    timer = null;
    void tryStart();
  }, ms);
}

/** Units with pending DIDs, in the configured order. */
export async function pendingUnits(d: Pick<BackgroundSweepDeps, 'presentUnits' | 'loadProgress' | 'getOrder'> = deps): Promise<string[]> {
  const [units, progress, order] = await Promise.all([d.presentUnits(), d.loadProgress(), d.getOrder()]);
  const remaining = Object.fromEntries(units.map((u) => [u, plannedRequests(planSweep([u], sweepRanges([u]), progress))]));
  const ordered = orderSweepUnits(units, remaining, order).filter((u) => (remaining[u] ?? 0) > 0);
  return [...ordered.filter((u) => !deferred.has(u)), ...ordered.filter((u) => deferred.has(u))];
}

function blockedReason(ignoreStarting = false): SweepPauseReason | 'none' | 'blocked' {
  const device = useDeviceStore.getState();
  if (!device.activeSession) return 'link';
  if (guestReason() !== null) return 'blocked'; // nothing it finds would be stored
  if (holds > 0) return 'discovery';
  if (userPaused) return 'user';
  if (device.ecuSilent) return 'silent';
  if (deps.isRunning() || (starting && !ignoreStarting)) return 'blocked';
  return 'none';
}

/**
 * Starts the sweep when nothing blocks it. `custom` (the advanced screen's «Explorar ahora» with
 * its own ranges) adds work; without it only pending default work starts a run.
 */
async function tryStart(custom: readonly CustomRange[] = []): Promise<void> {
  const blocked = blockedReason();
  if (blocked !== 'none') {
    if (blocked !== 'blocked') setReason(blocked);
    return;
  }
  starting = true;
  try {
    if (custom.length === 0 && !(await deps.isEnabled())) {
      setReason('disabled');
      return;
    }
    const units = await pendingUnits();
    for (const c of custom) if (!units.includes(c.ecu)) units.push(c.ecu);
    if (units.length === 0 || blockedReason(true) !== 'none') return;
    setReason(null);
    const session = useDeviceStore.getState().activeSession;
    // Resolves once started; the run's end is handled here, not awaited by the caller.
    void deps.start(units, { origin: 'background', custom, silentExempt: new Set(exempt) }).then((result) => {
      if (!installed || useDeviceStore.getState().activeSession !== session) return;
      const next = afterRun(result);
      if (next === null) return;
      if (next === deps.silentRetryMs) setReason('silent');
      schedule(next);
    });
  } catch (error) {
    logWarn('did_sweep', 'background sweep not started', errorMeta(error));
  } finally {
    starting = false;
  }
}

function onDeviceChange(state: ReturnType<typeof useDeviceStore.getState>, prev: ReturnType<typeof useDeviceStore.getState>): void {
  if (state.activeSession !== prev.activeSession) {
    clearTimer();
    deps.cancel('link'); // also a direct swap A → B: the run is bound to the old stack
    resetConnectionState();
    if (!state.activeSession) {
      setReason('link');
      return;
    }
    userPaused = false; // «Pausar» lasts until the next connection
    schedule(deps.startDelayMs);
    return;
  }
  if (state.ecuSilent !== prev.ecuSilent) {
    if (state.ecuSilent) {
      clearTimer();
      deps.cancel('ignition');
      setReason('silent');
    } else if (state.activeSession) {
      schedule(deps.startDelayMs);
    }
  }
}

/** RF1: mounts the background runner (once; App.tsx). Returns the cleanup: timer cleared, run stopped. */
export function installBackgroundSweep(overrides: Partial<BackgroundSweepDeps> = {}): () => void {
  if (installed) return () => undefined;
  deps = { ...DEFAULT_DEPS, ...overrides };
  installed = true;
  holds = 0;
  userPaused = false;
  resetConnectionState();
  const offDevice = useDeviceStore.subscribe(onDeviceChange);
  // A chunk was persisted (new summary) or a run ended: reload the progress view.
  const offStore = useDidSweepStore.subscribe((s, p) => {
    if ((s.summaries !== p.summaries && s.summaries.length > 0) || (p.running && !s.running)) void deps.refreshOverview();
  });
  if (useDeviceStore.getState().activeSession) schedule(deps.startDelayMs);
  void deps.refreshOverview();
  logInfo('did_sweep', 'background sweep installed', {});
  return () => {
    offDevice();
    offStore();
    clearTimer();
    deps.cancel('unmount');
    installed = false;
    deps = DEFAULT_DEPS;
  };
}

/**
 * RF3: no sweep while the release is pending. Stops a running one and resolves once it has stopped
 * (after its in-flight request), so the caller owns the bus. The release is idempotent.
 */
export async function holdBackgroundSweep(reason: string): Promise<() => void> {
  holds++;
  clearTimer();
  if (deps.isRunning()) {
    logInfo('did_sweep', 'background sweep held', { reason });
    deps.cancel('hold');
    await deps.stopped();
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds = Math.max(0, holds - 1);
    if (holds === 0) schedule(deps.startDelayMs);
  };
}

/** RF3 «Pausar»: until «Reanudar» or the next connection. */
export function pauseBackgroundSweep(): void {
  userPaused = true;
  clearTimer();
  deps.cancel('user');
  setReason('user');
}

/** «Reanudar» / «Explorar ahora»: starts at once (custom ranges included), skipping the start delay. */
export function resumeBackgroundSweep(custom: readonly CustomRange[] = []): Promise<void> {
  userPaused = false;
  clearTimer();
  return tryStart(custom);
}

/** The setting «Explorar centralitas en segundo plano». */
export async function setBackgroundSweepEnabled(on: boolean): Promise<void> {
  await setSweepBackgroundEnabled(on);
  if (on) {
    setReason(null);
    schedule(0);
  } else {
    clearTimer();
    deps.cancel('disabled');
    setReason('disabled');
  }
  await deps.refreshOverview();
}

/** Tests only. */
export function backgroundSweepStateForTests(): { installed: boolean; timer: boolean; holds: number; userPaused: boolean; deferred: string[]; exempt: string[] } {
  return { installed, timer: timer !== null, holds, userPaused, deferred: [...deferred.keys()], exempt: [...exempt] };
}
