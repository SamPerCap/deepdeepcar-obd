import { useEffect } from 'react';
import { AlertEngine, buildAlertRules, type FiredAlert } from '@/application/services/alert_engine';
import { VOLTAGE_PROFILES } from '@/core/constants/voltage_profiles';
import { useVehicleProfileStore } from '@/store/vehicle_profile_store';
import { readHealthSample } from '@/application/services/health_check_service';
import { engineObdRequester, withTransport } from '@/services/sensor_reader';
import { notifyAlert } from '@/services/alert_notifier';
import { Vibration } from 'react-native';
import { useDeviceStore } from '@/store/device_store';
import { useAlertStore } from '@/store/alert_store';
import { useDrivingStore } from '@/store/driving_store';
import { ALERT_VIBRATION } from '@/lib/alert_view';
import { parseMode01Response } from '@/infrastructure/raw_read_codec';
import { errorMeta } from '@/lib/error_meta';
import { logWarn } from '@/lib/logger';

/** SPEC 0050: every 5 s, 3 PIDs (05, 42, 0C); check PIDs that are not needed are excluded. */
export const ALERT_POLL_MS = 5000;
/**
 * Ticks in a row without a speed before driving mode is released (30 s). A failed read must not unlock
 * the app at speed; the limit covers an ignition switched off before a tick read 0 km/h.
 */
export const SPEED_LOST_TICKS = 6;
const NOT_NEEDED_PIDS = [0x06, 0x07, 0x1f];

export interface AlertMonitorDeps {
  sample: () => Promise<{ coolantC: number | null; voltage: number | null; rpm: number | null; speedKmh?: number | null }>;
  notify: (a: FiredAlert) => Promise<void>;
  now: () => number;
  /** P1-18: alert also inside the app (banner + vibration), even if the notification permission was denied. */
  showInApp?: (a: FiredAlert, at: number) => void;
  /** P1-17: speed of each tick that read one, for driving mode; null on disconnect or after SPEED_LOST_TICKS without it. */
  onSpeed?: (speedKmh: number | null) => void;
}

/** PID 0D (km/h); null if the ECU does not provide it. Runs inside the same mutex as the sample. */
async function readSpeed(requester: { sendAll(b: Buffer): Promise<Buffer[]> }): Promise<number | null> {
  try {
    const [resp] = await requester.sendAll(Buffer.from([0x01, 0x0d]));
    return parseMode01Response(resp, 0x0d)[0];
  } catch {
    return null;
  }
}

export function showAlertInApp(a: FiredAlert, at: number): void {
  useAlertStore.getState().push(a, at);
  Vibration.vibrate(ALERT_VIBRATION[a.level]);
}

const defaultDeps: AlertMonitorDeps = {
  sample: () =>
    withTransport(async (s) => {
      const obd = engineObdRequester(s);
      return { ...(await readHealthSample(obd, 0, new Set(NOT_NEEDED_PIDS))), speedKmh: await readSpeed(obd) };
    }, 'alert'), // P1-4: alerts jump ahead of telemetry in the queue
  notify: notifyAlert,
  now: Date.now,
  showInApp: showAlertInApp,
  onSpeed: (v) => (v === null ? useDrivingStore.getState().reset() : useDrivingStore.getState().updateSpeed(v))
};

/**
 * Alert loop while connected. A tick does not start until the previous one
 * finishes (chained setTimeout, not setInterval) and it stops on disconnect or
 * unmount: no orphan timers or reads (§12). Each tick takes the mutex once.
 */
export function useAlertMonitor(deps: AlertMonitorDeps = defaultDeps): void {
  const connected = useDeviceStore((s) => s.connectionStatus === 'connected');
  const voltageProfileId = useVehicleProfileStore((s) => s.voltageProfileId);
  useEffect(() => {
    if (!connected) return undefined;
    const engine = new AlertEngine(buildAlertRules(VOLTAGE_PROFILES[voltageProfileId]));
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let speedMisses = 0;
    const speedMissed = (): void => {
      if (++speedMisses === SPEED_LOST_TICKS) deps.onSpeed?.(null);
    };
    const tick = async (): Promise<void> => {
      try {
        const input = await deps.sample();
        if (stopped) return;
        if (input.speedKmh === null) speedMissed();
        else if (input.speedKmh !== undefined) {
          speedMisses = 0;
          deps.onSpeed?.(input.speedKmh);
        }
        const now = deps.now();
        for (const alert of engine.evaluate(input, now)) {
          deps.showInApp?.(alert, now);
          void deps.notify(alert);
        }
      } catch (error) {
        logWarn('alert_monitor', 'tick failed', errorMeta(error));
        if (!stopped) speedMissed();
      } finally {
        if (!stopped) timer = setTimeout(() => void tick(), ALERT_POLL_MS);
      }
    };
    timer = setTimeout(() => void tick(), ALERT_POLL_MS);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      deps.onSpeed?.(null); // on disconnect it is unknown whether the car is moving: driving mode is left
    };
  }, [connected, deps, voltageProfileId]);
}

/** UI-less component to mount the monitor at the app root. */
export function AlertMonitor(): null {
  useAlertMonitor();
  return null;
}
