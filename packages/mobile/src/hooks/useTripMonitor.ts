import { useCallback, useEffect, useRef, useState } from 'react';
import { TripAccumulator, type TripTotals } from '@/application/services/fuel_consumption';
import { detectFuelRoute, readFuelSample, DEFAULT_FUEL_PRICE, TRIP_SAMPLE_MS } from '@/application/services/trip_service';
import { withTransport } from '@/services/sensor_reader';
import { formatValue } from '@/lib/health_view';
import { errorMeta } from '@/lib/error_meta';
import { humanizeError } from '@/lib/humanize_error';
import { logError } from '@/lib/logger';

export interface TripMonitorState {
  running: boolean;
  route: string | null;
  instant: string | null;
  totals: TripTotals | null;
  error: string | null;
  price: string;
  setPrice: (p: string) => void;
  start: () => void;
  stop: () => void;
}

/**
 * SPEC 0051 — trayecto (sacado de HealthScreen, P1-10): ruta detectada al
 * empezar, una muestra (un mutex, prioridad `live`) cada 2 s sin solapes,
 * se para al desconectar o desmontar.
 */
export function useTripMonitor(connected: boolean): TripMonitorState {
  const [running, setRunning] = useState(false);
  const [route, setRoute] = useState<string | null>(null);
  const [instant, setInstant] = useState<string | null>(null);
  const [totals, setTotals] = useState<TripTotals | null>(null);
  const [price, setPrice] = useState(String(DEFAULT_FUEL_PRICE));
  const [error, setError] = useState<string | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const priceRef = useRef(DEFAULT_FUEL_PRICE);
  useEffect(() => () => stopRef.current?.(), []);
  useEffect(() => {
    const p = Number(price.replace(',', '.'));
    priceRef.current = Number.isFinite(p) && p >= 0 ? p : DEFAULT_FUEL_PRICE;
  }, [price]);
  useEffect(() => {
    if (!connected) stopRef.current?.();
  }, [connected]);

  const start = useCallback(() => {
    setError(null);
    setTotals(null);
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    stopRef.current = () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      stopRef.current = null;
      setRunning(false);
    };
    setRunning(true);
    void (async () => {
      try {
        const detected = await withTransport((s) => detectFuelRoute(s.connector));
        if (stopped) return;
        if (!detected.route) throw new Error('La centralita no da caudal de aire ni presión de admisión: no se puede estimar el consumo.');
        const fuelRoute = detected.route;
        setRoute(fuelRoute === 'maf' ? 'caudalímetro (PID 10)' : 'presión de admisión (speed-density)');
        const trip = new TripAccumulator(fuelRoute);
        const t0 = Date.now();
        const tick = async (): Promise<void> => {
          try {
            const s = await withTransport((st) => readFuelSample(st.connector, fuelRoute, detected.supported, Date.now() - t0), 'live');
            if (stopped) return;
            const r = trip.add(s);
            setInstant(r.lPer100Km !== null ? formatValue(r.lPer100Km, 'L/100 km') : r.lPerH !== null ? formatValue(r.lPerH, 'L/h') : null);
            setTotals(trip.totals(priceRef.current));
          } catch (e) {
            logError('HealthScreen.trip', 'trip sample failed', errorMeta(e));
          } finally {
            if (!stopped) timer = setTimeout(() => void tick(), TRIP_SAMPLE_MS);
          }
        };
        void tick();
      } catch (e) {
        logError('HealthScreen.trip', 'trip start failed', errorMeta(e));
        if (!stopped) {
          setError(humanizeError(e));
          stopRef.current?.();
        }
      }
    })();
  }, []);

  const stop = useCallback(() => stopRef.current?.(), []);
  return { running, route, instant, totals, error, price, setPrice, start, stop };
}
