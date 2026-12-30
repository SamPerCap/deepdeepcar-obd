import { AppState, type AppStateStatus } from 'react-native';
import { execAsync, initConnectionTables } from '@/db/database';
import { APP_META_TABLE } from '@/db/schema';
import { errorMeta } from '@/lib/error_meta';
import { logInfo, logWarn } from '@/lib/logger';
import { selectTripSignals, type TripSignal } from '@/lib/trip_format';
import { planTripPurge } from '@/lib/trip_retention';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import { LOCAL_VEHICLE_ID } from '@/config/vehicle';
import { GUEST_MESSAGE, guestReason } from '@/services/car_data_guard';
import { loadDiscoveryReports } from '@/services/discovery_repository';
import { addReadTap, currentPidPackSize, linkTuningOf, readCodeByRef, readCodesByRef } from '@/services/sensor_reader';
import { APP_VERSION } from '@/services/session_pipe_selector';
import { TripLogger } from '@/services/trip_logger';
import { sqliteTripStore, type TripStore } from '@/services/trip_repository';
import { useCopilotStore } from '@/store/copilot_store';
import { useDeviceStore } from '@/store/device_store';
import { useTripStore } from '@/store/trip_store';
import { planStudyGroups, studyCandidates, studySignals } from '@/lib/study_plan';
import { addToStudyRecord, loadStudyRecord } from '@/services/study_repository';
import { sweepBusStats } from '@/services/sweep_bus_stats';
import { startTripForeground, type TripForegroundHandle } from '@/services/trip_foreground';
import { backgroundActionsRunner } from '@/infrastructure/foreground/background_actions_runner';

/**
 * SPEC 0069 — app wiring of the trip logger: one logger per process, signals from the persisted
 * discovery, retention at the start of every trip (§36), auto-stop period from app_meta.
 */
export const IDLE_STOP_OPTIONS_MIN = [2, 5, 10] as const;
export const DEFAULT_IDLE_STOP_MIN = 5;
const IDLE_STOP_KEY = 'trip_idle_stop_min';

/** Spanish texts that reach the screen. */
export const TRIP_NEEDS_CONNECTION = 'Conecta el adaptador para registrar un viaje.';
export const TRIP_NEEDS_DISCOVERY = 'Primero detecta los sensores del coche en Ajustes.';

export const TRIP_NOTHING_TO_STUDY = 'No hay códigos desconocidos que investigar en este coche.';

/** SPEC 0083: `study` reads a few unknown codes many times next to known signals. */
export type TripMode = 'normal' | 'study';

/** A start refused for a reason the user can fix; its message is Spanish and shown as is. */
export class TripStartError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TripStartError';
    Object.setPrototypeOf(this, TripStartError.prototype);
  }
}

let logger: TripLogger | null = null;
/** True from the first await of startTrip until the logger runs: a double tap cannot start two trips. */
let starting = false;

export async function getTripIdleStopMin(): Promise<number> {
  try {
    await initConnectionTables();
    const res = await execAsync(`SELECT value FROM ${APP_META_TABLE} WHERE key = ?`, [IDLE_STOP_KEY]);
    const value = Number((res.rows._array[0] as { value?: string } | undefined)?.value);
    return (IDLE_STOP_OPTIONS_MIN as readonly number[]).includes(value) ? value : DEFAULT_IDLE_STOP_MIN;
  } catch {
    return DEFAULT_IDLE_STOP_MIN;
  }
}

export async function setTripIdleStopMin(min: number): Promise<void> {
  useTripStore.getState().setIdleStopMin(min);
  await initConnectionTables();
  await execAsync(`INSERT OR REPLACE INTO ${APP_META_TABLE} (key, value) VALUES (?, ?)`, [IDLE_STOP_KEY, String(min)]);
}

/** RF2: every SUPPORTED code of every unit's persisted discovery, as trip signals. */
export async function loadTripSignals(): Promise<TripSignal[]> {
  const reports = await loadDiscoveryReports(LOCAL_VEHICLE_ID);
  const codes = reports.flatMap((r) => r.codes.map((c) => c.toJSON()));
  const index = catalogIndex();
  return selectTripSignals(
    codes.map((c) => ({ kind: c.kind, id: c.id, ecuAddress: c.ecuAddress.toUpperCase(), status: c.status, payloadLength: c.payloadLength })),
    (key) => index.get(key)
  );
}

/**
 * RF4 retention (production call-site: `startTrip`, §36): closes trips a crash left open, then
 * deletes the oldest beyond MAX_TRIPS / MAX_TRIP_BYTES. Never throws.
 */
export async function purgeTrips(store: TripStore = sqliteTripStore, now: number = Date.now()): Promise<number[]> {
  try {
    const closed = await store.closeOpenTrips(now);
    const ids = planTripPurge(await store.listTrips(), { activeId: null });
    await store.deleteTrips(ids);
    if (closed > 0 || ids.length > 0) logInfo('trip_service', 'trips housekeeping', { closed, purged: ids });
    return ids;
  } catch (error) {
    logWarn('trip_service', 'trip purge failed', errorMeta(error));
    return [];
  }
}

type TripEmit = (type: string, info: Record<string, unknown> | null) => void;

/** The running logger's event sink, captured by subscribeTripEvents (SPEC 0078: foreground service events). */
let tripEmit: TripEmit | null = null;

/**
 * Copilot toggles, ECU-silent changes and (SPEC 0078 RF5) app foreground/background transitions
 * become trip events.
 */
function subscribeTripEvents(emit: TripEmit): () => void {
  tripEmit = emit;
  const offCopilot = useCopilotStore.subscribe((s, prev) => {
    if (s.enabled !== prev.enabled) emit('copilot', { on: s.enabled });
  });
  const offSilent = useDeviceStore.subscribe((s, prev) => {
    if (s.ecuSilent !== prev.ecuSilent) emit(s.ecuSilent ? 'ecu_silent' : 'ecu_answering', null);
  });
  const appState = AppState.addEventListener('change', (state: AppStateStatus) => emit('app_state', { state }));
  return () => {
    offCopilot();
    offSilent();
    appState.remove();
    if (tripEmit === emit) tripEmit = null;
  };
}

/** SPEC 0078: calls back whenever the BLE session appears or disappears. */
function subscribeSession(onChange: (hasSession: boolean) => void): () => void {
  return useDeviceStore.subscribe((s, prev) => {
    const has = s.activeSession !== null;
    if (has !== (prev.activeSession !== null)) onChange(has);
  });
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** SPEC 0083 RF6: how many unknown codes a study trip could read; 0 when the discovery is missing or unreadable. */
export async function countStudyCandidates(): Promise<number> {
  try {
    return studyCandidates(await loadTripSignals()).length;
  } catch (error) {
    logWarn('trip_service', 'study candidates unavailable', errorMeta(error));
    return 0;
  }
}

/**
 * RF1: starts logging every supported sensor. @throws (Spanish message) without a connection or
 * without a discovery; when a trip is already running.
 */
export async function startTrip(mode: TripMode = 'normal'): Promise<number> {
  if (starting || logger?.isActive()) throw new TripStartError('Ya hay un viaje en curso.');
  if (!useDeviceStore.getState().activeSession) throw new TripStartError(TRIP_NEEDS_CONNECTION);
  const guest = guestReason();
  if (guest) throw new TripStartError(GUEST_MESSAGE[guest]);
  starting = true;
  try {
    return await startLogger(mode);
  } finally {
    starting = false;
  }
}

async function startLogger(mode: TripMode): Promise<number> {
  const all = await loadTripSignals();
  if (all.length === 0) throw new TripStartError(TRIP_NEEDS_DISCOVERY);
  const candidates = mode === 'study' ? studyCandidates(all) : [];
  if (mode === 'study' && candidates.length === 0) throw new TripStartError(TRIP_NOTHING_TO_STUDY);
  const signals = mode === 'study' ? studySignals(all) : all;
  // Before the purge: the first time, the record is seeded from the stored trips.
  const studyGroups = mode === 'study' ? planStudyGroups(candidates, await loadStudyRecord()) : [];
  await purgeTrips();
  const idleStopMin = await getTripIdleStopMin();
  const store = useTripStore.getState();
  let foreground: TripForegroundHandle | null = null;
  const current = new TripLogger({
    now: Date.now,
    sleep,
    read: readCodeByRef,
    // SPEC 0070: batches go out packed (multi-PID / multi-DID) when the connection's link tuning allows it.
    readBatch: readCodesByRef,
    packSize: currentPidPackSize,
    linkInfo: () => {
      const tuning = linkTuningOf();
      return tuning ? { ...tuning } : null;
    },
    hasSession: () => useDeviceStore.getState().activeSession !== null,
    addReadTap,
    store: sqliteTripStore,
    appVersion: APP_VERSION,
    idleStopMs: idleStopMin * 60_000,
    subscribe: subscribeTripEvents,
    sweepStats: sweepBusStats,
    onStatus: (status) => {
      store.setStatus(status);
      foreground?.onStatus(status);
    }
  });
  logger = current;
  const id = await current.start(signals, { studyGroups });
  void current.finished.then(() => {
    useTripStore.getState().setStatus(current.status());
    const learnt = current.studyRecord();
    return learnt ? addToStudyRecord(learnt) : undefined; // never throws
  });
  // SPEC 0078: keep logging with the app in the background / screen off. Started here, from the
  // user's tap with the app in the foreground (Android 12+ forbids starting it from the background).
  // Not awaited: a native start that never answers must not leave the start button busy; it never throws.
  void startTripForeground(current.finished, {
    runner: backgroundActionsRunner,
    now: Date.now,
    hasSession: () => useDeviceStore.getState().activeSession !== null,
    subscribeSession,
    emit: (type, info) => tripEmit?.(type, info)
  }).then((handle) => {
    foreground = handle;
  });
  return id;
}

/**
 * SPEC 0071 RF4: bus context of the background DID sweep from the running trip (fast period and its
 * worst lateness); null when no trip is logging.
 */
export function activeTripFastLag(): { periodMs: number; lag: number } | null {
  return logger?.isActive() ? logger.fastLag() : null;
}

/** SPEC 0083 RF4: a study trip is running, so the background DID sweep stays off the bus. */
export function isStudyTripActive(): boolean {
  return logger?.isStudying() ?? false;
}

/** RF1: stops the running trip (no-op without one); resolves once it is written. */
export async function stopTrip(): Promise<void> {
  await logger?.stop('user');
}

/** Loads the auto-stop setting and the latest stored trip into the store (Home mount). */
export async function hydrateTripStore(): Promise<void> {
  const store = useTripStore.getState();
  store.setIdleStopMin(await getTripIdleStopMin());
  if (store.lastTripId === null) {
    try {
      const [latest] = await sqliteTripStore.listTrips();
      if (latest) useTripStore.getState().setLastTripId(latest.id);
    } catch (error) {
      logWarn('trip_service', 'trip list unavailable', errorMeta(error));
    }
  }
}
