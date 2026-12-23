import { useCallback, useEffect, useRef, useState } from 'react';
import { Vibration } from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import {
  BATTERY_END_TEXT,
  evaluateBatteryTest,
  hasBatteryResult,
  runBatteryTest,
  type BatteryPhase,
  type BatteryTestResult,
  type BatteryType
} from '@/application/services/battery_test_service';
import { DRIVING_BLOCKED_MESSAGE } from '@/lib/driving_mode';
import { errorMeta } from '@/lib/error_meta';
import { hapticError, hapticSuccess } from '@/lib/haptics';
import { humanizeError } from '@/lib/humanize_error';
import { logError } from '@/lib/logger';
import { withTransport } from '@/services/sensor_reader';
import { currentVoltageProfile } from '@/store/vehicle_profile_store';

const KEEP_AWAKE_TAG = 'battery-test';
const CRANK_VIBRATION = [0, 500, 200, 500];

export interface BatteryTestState {
  /** null = not running; `progress` null while waiting for the start. */
  step: { phase: BatteryPhase; progress: number | null } | null;
  result: BatteryTestResult | null;
  notice: string | null;
  error: string | null;
  start: (options: { batteryType: BatteryType; rested: boolean }) => void;
  cancel: () => void;
}

/**
 * SPEC 0087 RF7/RF11 — runs the battery test: screen on, vibration when it is time to start, cancel,
 * link loss (keeps what was measured), driving (cancels) and unmount (stops the loop and its sleeps).
 */
export function useBatteryTest(connected: boolean, blocked: boolean): BatteryTestState {
  const [step, setStep] = useState<BatteryTestState['step']>(null);
  const [result, setResult] = useState<BatteryTestResult | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runId = useRef(0);
  const linkUp = useRef(connected);
  /** Set at the first drop and kept until the next start: a quick reconnection must not hide it. */
  const linkLost = useRef(false);
  const sleeps = useRef(new Map<ReturnType<typeof setTimeout>, () => void>());

  linkUp.current = connected;
  useEffect(() => {
    if (!connected) linkLost.current = true;
  }, [connected]);

  /** Invalidates the current run and wakes its sleep, so its loop ends now and not at the next tick. */
  const abandon = useCallback(() => {
    runId.current++;
    const pending = [...sleeps.current];
    sleeps.current.clear();
    pending.forEach(([timer, wake]) => {
      clearTimeout(timer);
      wake();
    });
    deactivateKeepAwake(KEEP_AWAKE_TAG);
  }, []);
  useEffect(() => abandon, [abandon]);

  const stop = useCallback(
    (message: string | null) => {
      abandon();
      setStep(null);
      setNotice(message);
    },
    [abandon]
  );
  const cancel = useCallback(() => stop(BATTERY_END_TEXT.cancelled), [stop]);

  const busy = step !== null;
  useEffect(() => {
    if (busy && blocked) stop(DRIVING_BLOCKED_MESSAGE);
  }, [busy, blocked, stop]);

  const phase = step?.phase;
  useEffect(() => {
    if (phase === 'crank') Vibration.vibrate(CRANK_VIBRATION);
  }, [phase]);

  const start = useCallback<BatteryTestState['start']>(
    (options) => {
      abandon();
      const id = runId.current;
      const stale = (): boolean => runId.current !== id;
      linkLost.current = !linkUp.current;
      setStep({ phase: 'rest', progress: 0 });
      setResult(null);
      setNotice(null);
      setError(null);
      activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined); // if it fails, the test continues
      runBatteryTest({
        withTransport: (fn) => withTransport((s) => fn(s.connector)),
        now: Date.now,
        sleep: (ms) =>
          new Promise((resolve) => {
            if (stale()) return resolve();
            const timer = setTimeout(() => {
              sleeps.current.delete(timer);
              resolve();
            }, ms);
            sleeps.current.set(timer, resolve);
          }),
        stopReason: () => (stale() ? 'cancelled' : linkLost.current ? 'link_lost' : null),
        onProgress: (p, progress) => {
          if (!stale()) setStep({ phase: p, progress });
        }
      })
        .then((measurements) => {
          if (stale()) return;
          setNotice(BATTERY_END_TEXT[measurements.end]);
          if (!hasBatteryResult(measurements)) return hapticError();
          setResult(evaluateBatteryTest(measurements, { ...options, profile: currentVoltageProfile() }));
          hapticSuccess();
        })
        .catch((e: unknown) => {
          logError('useBatteryTest', 'battery test failed', errorMeta(e));
          if (stale()) return;
          setError(humanizeError(e));
          hapticError();
        })
        .finally(() => {
          if (stale()) return;
          setStep(null);
          deactivateKeepAwake(KEEP_AWAKE_TAG);
        });
    },
    [abandon]
  );

  return { step, result, notice, error, start, cancel };
}
