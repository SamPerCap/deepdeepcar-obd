import { mean, median } from 'simple-statistics';
import type { ObdRequester } from '@/application/services/dtc_service';
import { parseMode01Response } from '@/infrastructure/raw_read_codec';
import { errorMeta } from '@/lib/error_meta';
import { logDecision, logWarn } from '@/lib/logger';
import { worstTraffic, type Traffic } from '@/core/value_objects/traffic';
import { VOLTAGE_PROFILES, sustainedMax, type VoltageProfile } from '@/core/constants/voltage_profiles';

/** SPEC 0049 — one sample of the guided check; null = PID not supported or read failed. */
export interface HealthSample {
  readonly tMs: number;
  readonly rpm: number | null; // 0C
  readonly voltage: number | null; // 42, control module
  readonly coolantC: number | null; // 05
  readonly stft: number | null; // 06, %
  readonly ltft: number | null; // 07, %
  readonly runTimeS: number | null; // 1F, s since start
}

const CONVENTIONAL = VOLTAGE_PROFILES.conventional;

/**
 * Thresholds documented in the SPEC (indicative, 12 V petrol engine). The voltage ones are those
 * of the conventional profile; evaluateHealth uses those of the profile passed to it (Audit P1-5).
 */
export const HEALTH_THRESHOLDS = {
  restVoltGreen: CONVENTIONAL.restGreen,
  restVoltAmber: CONVENTIONAL.restAmber,
  chargeVoltMin: CONVENTIONAL.chargeGreenMin,
  chargeVoltMax: CONVENTIONAL.chargeGreenMax,
  chargeVoltAmberMin: CONVENTIONAL.chargeAmberMin,
  chargeVoltAmberMax: CONVENTIONAL.chargeAmberMax,
  runningRpm: 500,
  thermostatWarmS: 600,
  thermostatGreenC: 80,
  thermostatAmberC: 75,
  overheatC: 110,
  trimWarmC: 70,
  trimGreenPct: 10,
  trimAmberPct: 20,
  minSamples: 3
} as const;

export interface HealthCheckItem {
  readonly id: 'batteryRest' | 'charging' | 'thermostat' | 'fuelTrim';
  readonly label: string;
  readonly traffic: Traffic;
  readonly message: string;
  readonly measured: number | null;
}

export interface HealthCheckResult {
  readonly verdict: Traffic;
  readonly checks: readonly HealthCheckItem[];
  readonly sampleCount: number;
}

const T = HEALTH_THRESHOLDS;
const nums = (xs: readonly (number | null)[]): number[] => xs.filter((x): x is number => x !== null && Number.isFinite(x));
const round = (x: number, d = 2): number => Math.round(x * 10 ** d) / 10 ** d;

function batteryRest(samples: readonly HealthSample[], p: VoltageProfile): HealthCheckItem {
  const v = nums(samples.filter((s) => s.rpm === 0).map((s) => s.voltage));
  const base = { id: 'batteryRest' as const, label: 'Batería en reposo (motor parado)' };
  if (v.length < T.minSamples) return { ...base, traffic: 'grey', measured: null, message: 'Sin lecturas con el motor parado: pon el contacto sin arrancar unos segundos.' };
  const m = round(median(v));
  const traffic: Traffic = m >= p.restGreen ? 'green' : m >= p.restAmber ? 'amber' : 'red';
  const msg = { green: 'carga correcta', amber: 'carga baja; recárgala o revísala', red: 'muy descargada o al final de su vida', grey: '' }[traffic];
  return { ...base, traffic, measured: m, message: `${m} V: ${msg}.` };
}

function charging(samples: readonly HealthSample[], p: VoltageProfile): HealthCheckItem {
  const v = nums(samples.filter((s) => (s.rpm ?? 0) >= T.runningRpm).map((s) => s.voltage));
  const base = { id: 'charging' as const, label: 'Carga del alternador (motor en marcha)' };
  if (v.length < T.minSamples) return { ...base, traffic: 'grey', measured: null, message: 'Sin lecturas con el motor en marcha.' };
  // Audit P1-5: a smart alternator charges in bursts; the highest sustained level counts, not the median.
  const m = round(p.chargeStatistic === 'median' ? median(v) : (sustainedMax(v, T.minSamples) as number));
  const traffic: Traffic =
    m >= p.chargeGreenMin && m <= p.chargeGreenMax ? 'green' : m >= p.chargeAmberMin && m <= p.chargeAmberMax ? 'amber' : 'red';
  const msg = m < p.chargeGreenMin ? 'carga insuficiente' : m > p.chargeGreenMax ? 'sobrecarga (regulador)' : 'carga correcta';
  const note = p.chargeStatistic === 'sustainedMax' ? ' (máximo sostenido; alternador inteligente)' : '';
  return { ...base, traffic, measured: m, message: `${m} V${note}: ${msg}.` };
}

function thermostat(samples: readonly HealthSample[]): HealthCheckItem {
  const c = nums(samples.map((s) => s.coolantC));
  const run = Math.max(0, ...nums(samples.map((s) => s.runTimeS)));
  const base = { id: 'thermostat' as const, label: 'Temperatura / termostato' };
  if (c.length < T.minSamples) return { ...base, traffic: 'grey', measured: null, message: 'Sin lecturas de temperatura del refrigerante.' };
  const max = Math.max(...c);
  if (max >= T.overheatC) return { ...base, traffic: 'red', measured: max, message: `${max} °C: sobrecalentamiento. Para el motor y revisa el circuito de refrigeración.` };
  if (max >= T.thermostatGreenC) return { ...base, traffic: 'green', measured: max, message: `${max} °C: alcanza la temperatura de trabajo.` };
  if (run < T.thermostatWarmS) {
    return { ...base, traffic: 'grey', measured: max, message: `${max} °C con ${Math.round(run / 60)} min de marcha: repite con el motor caliente (más de ${T.thermostatWarmS / 60} min).` };
  }
  const traffic: Traffic = max >= T.thermostatAmberC ? 'amber' : 'red';
  return { ...base, traffic, measured: max, message: `${max} °C tras ${Math.round(run / 60)} min: no llega a temperatura, posible termostato abierto.` };
}

function fuelTrim(samples: readonly HealthSample[]): HealthCheckItem {
  const warm = samples.filter((s) => (s.coolantC ?? -Infinity) >= T.trimWarmC && (s.rpm ?? 0) >= T.runningRpm);
  const total = nums(warm.map((s) => (s.stft === null || s.ltft === null ? null : s.stft + s.ltft)));
  const base = { id: 'fuelTrim' as const, label: 'Corrección de mezcla (fuel trims)' };
  if (total.length < T.minSamples) return { ...base, traffic: 'grey', measured: null, message: `Hace falta el motor caliente (≥ ${T.trimWarmC} °C) y en marcha.` };
  const m = round(mean(total), 1);
  const a = Math.abs(m);
  const traffic: Traffic = a <= T.trimGreenPct ? 'green' : a <= T.trimAmberPct ? 'amber' : 'red';
  const dir = m > 0 ? 'añade combustible (mezcla pobre: aire falso, inyección o presión)' : 'quita combustible (mezcla rica)';
  return { ...base, traffic, measured: m, message: traffic === 'green' ? `${m} %: dentro de lo normal.` : `${m} %: la centralita ${dir}.` };
}


/** SPEC 0049 — pure evaluation of the check; one `logDecision` per rule. */
export function evaluateHealth(samples: readonly HealthSample[], profile: VoltageProfile = CONVENTIONAL): HealthCheckResult {
  const checks = [batteryRest(samples, profile), charging(samples, profile), thermostat(samples), fuelTrim(samples)];
  const thresholds: Record<HealthCheckItem['id'], string> = {
    batteryRest: `>=${profile.restGreen}/${profile.restAmber} V`,
    charging: `${profile.chargeGreenMin}-${profile.chargeGreenMax} V (${profile.id}, ${profile.chargeStatistic})`,
    thermostat: `>=${T.thermostatGreenC} °C tras ${T.thermostatWarmS} s`,
    fuelTrim: `|trim|<=${T.trimGreenPct}/${T.trimAmberPct} %`
  };
  for (const c of checks) logDecision('health_check', { rule: c.id, measured: c.measured, threshold: thresholds[c.id], result: c.traffic });
  const verdict = worstTraffic(checks.map((c) => c.traffic)); // UI step 5b: a missing datum does not leave the verdict green
  return { verdict, checks, sampleCount: samples.length };
}

const PIDS = {
  rpm: { pid: 0x0c, decode: (d: Buffer) => d.readUInt16BE(0) / 4 },
  voltage: { pid: 0x42, decode: (d: Buffer) => d.readUInt16BE(0) / 1000 },
  coolantC: { pid: 0x05, decode: (d: Buffer) => d[0] - 40 },
  stft: { pid: 0x06, decode: (d: Buffer) => ((d[0] - 128) * 100) / 128 },
  ltft: { pid: 0x07, decode: (d: Buffer) => ((d[0] - 128) * 100) / 128 },
  runTimeS: { pid: 0x1f, decode: (d: Buffer) => d.readUInt16BE(0) }
} as const;

/** One sample: 6 mode 01 reads. A PID that fails → null (and is no longer requested if it gives NO DATA). */
export async function readHealthSample(requester: ObdRequester, tMs: number, unsupported: Set<number> = new Set()): Promise<HealthSample> {
  const out: Record<string, number | null> = {};
  for (const [key, { pid, decode }] of Object.entries(PIDS)) {
    if (unsupported.has(pid)) {
      out[key] = null;
      continue;
    }
    try {
      const [resp] = await requester.sendAll(Buffer.from([0x01, pid]));
      out[key] = decode(parseMode01Response(resp, pid));
    } catch (error) {
      if (error instanceof Error && /NO DATA/.test(error.message)) unsupported.add(pid);
      else logWarn('health_check', 'sample read failed', { pid, ...errorMeta(error) });
      out[key] = null;
    }
  }
  return { tMs, ...(out as Omit<HealthSample, 'tMs'>) };
}

export interface SamplingDeps {
  /** Runs `fn` inside the transport mutex; one call per sample so telemetry is not blocked. */
  withTransport: <R>(fn: (requester: ObdRequester) => Promise<R>) => Promise<R>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  isCancelled: () => boolean;
  onSample?: (s: HealthSample, index: number) => void;
}

/**
 * SPEC 0049 — samples `count` times every `intervalMs`. Each sample takes and releases the mutex (§44),
 * so live readings interleave. Stops on cancel (screen unmount).
 */
export async function collectHealthSamples(count: number, intervalMs: number, deps: SamplingDeps): Promise<HealthSample[]> {
  const samples: HealthSample[] = [];
  const unsupported = new Set<number>();
  const t0 = deps.now();
  for (let i = 0; i < count && !deps.isCancelled(); i++) {
    const s = await deps.withTransport((r) => readHealthSample(r, deps.now() - t0, unsupported));
    samples.push(s);
    deps.onSample?.(s, i);
    if (i < count - 1 && !deps.isCancelled()) await deps.sleep(intervalMs);
  }
  return samples;
}

export const HEALTH_CHECK_INSTRUCTIONS =
  'Pon el contacto sin arrancar; cuando lleve unos segundos midiendo, arranca y deja el motor al ralentí hasta el final. ' +
  'Con el motor ya caliente, el termostato y la mezcla salen más fiables.';

export const HEALTH_CHECK_DISCLAIMER =
  'Orientativo, con umbrales genéricos para gasolina y 12 V. Una lectura fuera de rango es una pista, no un diagnóstico: confírmalo en un taller.';
