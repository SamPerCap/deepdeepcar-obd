import { median, medianAbsoluteDeviation } from 'simple-statistics';
import type { Traffic } from '@/core/value_objects/traffic';

/**
 * SPEC 0052 — deriva de métricas por arranque (código propio, sin dependencias
 * además de mediana/MAD). z robusto (mediana/MAD) para el último punto y CUSUM
 * bilateral para cambios lentos.
 *
 * P1-7 — línea base adaptativa: los últimos `evalWindow` puntos se evalúan contra
 * los `maxBaseline` puntos inmediatamente anteriores (ventana deslizante), así un
 * cambio lento y antiguo (estación del año) se absorbe y el CUSUM no arrastra todo
 * el histórico. Mientras hay pocos puntos la línea base crece como antes (los
 * primeros hasta maxBaseline). `anchorIndex` reancla: ignora lo anterior.
 */

export type DriftMetric = 'restVoltage' | 'chargeVoltage' | 'fuelTrim' | 'warmCoolantMax';

export const DRIFT_PARAMS = {
  minBaseline: 5,
  maxBaseline: 10,
  evalWindow: 6,
  zAmber: 2.5,
  zRed: 3.5,
  cusumK: 0.5,
  cusumH: 5,
  madToSigma: 1.4826
} as const;

/** Escala mínima por métrica: evita z enormes cuando la línea base es casi constante (MAD ≈ 0). */
export const MIN_SCALE: Readonly<Record<DriftMetric, number>> = {
  restVoltage: 0.05,
  chargeVoltage: 0.05,
  fuelTrim: 1,
  warmCoolantMax: 1
};

export const DRIFT_LABEL: Readonly<Record<DriftMetric, string>> = {
  restVoltage: 'Batería en reposo (V)',
  chargeVoltage: 'Carga del alternador (V)',
  fuelTrim: 'Corrección de mezcla (%)',
  warmCoolantMax: 'Temperatura máxima del motor (°C)'
};

export interface DriftResult {
  readonly metric: DriftMetric;
  readonly traffic: Traffic;
  readonly points: number;
  readonly baselineMedian: number | null;
  readonly latest: number | null;
  readonly z: number | null;
  readonly cusumUp: number;
  readonly cusumDown: number;
  readonly message: string;
}

/** CUSUM bilateral sobre z ya estandarizados; devuelve el máximo alcanzado en cada sentido. */
export function cusum(zs: readonly number[], k: number = DRIFT_PARAMS.cusumK): { up: number; down: number } {
  let sp = 0;
  let sn = 0;
  let up = 0;
  let down = 0;
  for (const z of zs) {
    sp = Math.max(0, sp + z - k);
    sn = Math.max(0, sn - z - k);
    up = Math.max(up, sp);
    down = Math.max(down, sn);
  }
  return { up, down };
}

export interface DriftOptions {
  /** Índice desde el que cuentan los puntos (reanclaje tras una reparación o cambio de batería). */
  readonly anchorIndex?: number;
}

export function analyzeDrift(metric: DriftMetric, series: readonly number[], options: DriftOptions = {}): DriftResult {
  const P = DRIFT_PARAMS;
  const values = series.slice(Math.max(0, options.anchorIndex ?? 0));
  const empty = { metric, points: values.length, cusumUp: 0, cusumDown: 0 };
  if (values.length < P.minBaseline + 1) {
    return {
      ...empty,
      traffic: 'grey',
      baselineMedian: null,
      latest: values.at(-1) ?? null,
      z: null,
      message: `Hacen falta ${P.minBaseline + 1} chequeos para comparar (hay ${values.length}).`
    };
  }
  const n = values.length;
  const evalN = Math.min(P.evalWindow, n - Math.min(P.maxBaseline, n - 1));
  const baseEnd = n - evalN;
  const base = values.slice(Math.max(0, baseEnd - P.maxBaseline), baseEnd);
  const m = median([...base]);
  const scale = Math.max(P.madToSigma * medianAbsoluteDeviation([...base]), MIN_SCALE[metric]);
  const rest = values.slice(baseEnd).map((v) => (v - m) / scale);
  const z = rest[rest.length - 1];
  const { up, down } = cusum(rest);
  const latest = values[values.length - 1];
  const absZ = Math.abs(z);
  const sustained = up >= P.cusumH || down >= P.cusumH;
  const traffic: Traffic = absZ >= P.zRed ? 'red' : absZ >= P.zAmber || sustained ? 'amber' : 'green';
  const dir = (sustained ? (up >= down ? 1 : -1) : Math.sign(z)) > 0 ? 'al alza' : 'a la baja';
  const message =
    traffic === 'green'
      ? `Estable respecto a tu línea base (${round(m)}).`
      : absZ >= P.zAmber
        ? `Último valor ${round(latest)} lejos de tu línea base ${round(m)} (z = ${round(z, 1)}), ${dir}.`
        : `Deriva sostenida ${dir} desde la línea base ${round(m)}.`;
  return { ...empty, traffic, baselineMedian: m, latest, z, cusumUp: up, cusumDown: down, message };
}

const round = (x: number, d = 2): number => Math.round(x * 10 ** d) / 10 ** d;
