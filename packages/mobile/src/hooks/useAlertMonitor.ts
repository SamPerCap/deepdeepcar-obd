import { useEffect } from 'react';
import { AlertEngine, buildAlertRules, type FiredAlert } from '@/application/services/alert_engine';
import { VOLTAGE_PROFILES } from '@/core/constants/voltage_profiles';
import { useVehicleProfileStore } from '@/store/vehicle_profile_store';
import { readHealthSample } from '@/application/services/health_check_service';
import { withTransport } from '@/services/sensor_reader';
import { notifyAlert } from '@/services/alert_notifier';
import { Vibration } from 'react-native';
import { useDeviceStore } from '@/store/device_store';
import { useAlertStore } from '@/store/alert_store';
import { useDrivingStore } from '@/store/driving_store';
import { ALERT_VIBRATION } from '@/lib/alert_view';
import { parseMode01Response } from '@/infrastructure/raw_read_codec';
import { errorMeta } from '@/lib/error_meta';
import { logWarn } from '@/lib/logger';

/** SPEC 0050: cada 5 s, 3 PIDs (05, 42, 0C); los PIDs del chequeo que no hacen falta se excluyen. */
export const ALERT_POLL_MS = 5000;
const NOT_NEEDED_PIDS = [0x06, 0x07, 0x1f];

export interface AlertMonitorDeps {
  sample: () => Promise<{ coolantC: number | null; voltage: number | null; rpm: number | null; speedKmh?: number | null }>;
  notify: (a: FiredAlert) => Promise<void>;
  now: () => number;
  /** P1-18: alerta también dentro de la app (banner + vibración), aunque se haya denegado el permiso de notificaciones. */
  showInApp?: (a: FiredAlert, at: number) => void;
  /** P1-17: velocidad de cada tick para el modo conducción; null al desconectar. */
  onSpeed?: (speedKmh: number | null) => void;
}

/** PID 0D (km/h); null si la ECU no lo da. Va dentro del mismo mutex que la muestra. */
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
    withTransport(async (s) => ({
      ...(await readHealthSample(s.connector, 0, new Set(NOT_NEEDED_PIDS))),
      speedKmh: await readSpeed(s.connector)
    }), 'alert'), // P1-4: las alertas adelantan a la telemetría en la cola
  notify: notifyAlert,
  now: Date.now,
  showInApp: showAlertInApp,
  onSpeed: (v) => (v === null ? useDrivingStore.getState().reset() : useDrivingStore.getState().updateSpeed(v))
};

/**
 * Bucle de alertas mientras hay conexión. Un tick no empieza hasta que acaba el
 * anterior (setTimeout encadenado, no setInterval) y se corta al desconectar o
 * desmontar: sin timers ni lecturas huérfanas (§12). Cada tick toma el mutex una vez.
 */
export function useAlertMonitor(deps: AlertMonitorDeps = defaultDeps): void {
  const connected = useDeviceStore((s) => s.connectionStatus === 'connected');
  const voltageProfileId = useVehicleProfileStore((s) => s.voltageProfileId);
  useEffect(() => {
    if (!connected) return undefined;
    const engine = new AlertEngine(buildAlertRules(VOLTAGE_PROFILES[voltageProfileId]));
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async (): Promise<void> => {
      try {
        const input = await deps.sample();
        if (stopped) return;
        if (input.speedKmh !== undefined) deps.onSpeed?.(input.speedKmh);
        const now = deps.now();
        for (const alert of engine.evaluate(input, now)) {
          deps.showInApp?.(alert, now);
          void deps.notify(alert);
        }
      } catch (error) {
        logWarn('alert_monitor', 'tick failed', errorMeta(error));
      } finally {
        if (!stopped) timer = setTimeout(() => void tick(), ALERT_POLL_MS);
      }
    };
    timer = setTimeout(() => void tick(), ALERT_POLL_MS);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      deps.onSpeed?.(null); // al desconectar no se sabe si va en marcha: se sale del modo conducción
    };
  }, [connected, deps, voltageProfileId]);
}

/** Componente sin UI para montar el monitor en la raíz de la app. */
export function AlertMonitor(): null {
  useAlertMonitor();
  return null;
}
