import { median } from 'simple-statistics';
import type { ObdRequester } from '@/application/services/dtc_service';
import { BATTERY_TEST_THRESHOLDS as T, VOLTAGE_PROFILES, sustainedMax, type VoltageProfile } from '@/core/constants/voltage_profiles';
import { worstTraffic, type Traffic } from '@/core/value_objects/traffic';
import { parseMode01Response } from '@/infrastructure/raw_read_codec';
import { errorMeta } from '@/lib/error_meta';
import { logDecision, logInfo, logWarn } from '@/lib/logger';

/**
 * SPEC 0087 B — guided battery test: rest, cranking, charging at idle and with consumers. Step idea from
 * Caruspex `battery_test.rs`; own code and the app's voltage profiles. A step that was not measured
 * properly is grey («No disponible»), never green.
 */
export type BatteryType = 'unknown' | 'flooded' | 'efb' | 'agm';
export type VoltageSource = 'adapter' | 'ecu';
export type BatteryPhase = 'rest' | 'crank' | 'idle' | 'load';

export interface VoltageSample {
  readonly t: number;
  /** null = the read failed. */
  readonly v: number | null;
}
export interface EngineSample extends VoltageSample {
  readonly rpm: number | null;
}
export interface RestSample extends EngineSample {
  /** PID 42, to cross-check the adapter; null when not read. */
  readonly ecuV: number | null;
}

export type BatteryTestEnd = 'completed' | 'cancelled' | 'link_lost' | 'adapter_reset' | 'engine_running' | 'not_started' | 'no_voltage';

export interface BatteryMeasurements {
  readonly end: BatteryTestEnd;
  readonly source: VoltageSource | null;
  readonly rest: readonly RestSample[];
  readonly crank: readonly VoltageSample[];
  readonly idle: readonly EngineSample[];
  readonly load: readonly EngineSample[];
}

export interface BatteryTestOptions {
  readonly batteryType: BatteryType;
  /** Engine stopped for at least two hours: the surface charge is gone. */
  readonly rested: boolean;
  readonly profile: VoltageProfile;
}

export interface BatteryTestItem {
  readonly id: 'rest' | 'crank' | 'idle' | 'load';
  readonly label: string;
  readonly traffic: Traffic;
  readonly message: string;
  readonly measured: number | null;
}
export interface BatteryTestResult {
  readonly verdict: Traffic;
  readonly checks: readonly BatteryTestItem[];
}

export const RUNNING_RPM = 500;
const STOPPED_RPM = 100;
const MIN_SAMPLES = 3;
/** Cranking lasts under a second: with longer gaps the lowest part can fall between two reads. */
export const CRANK_MAX_GAP_MS = 250;
export const CRANK_MIN_READS = 3;

const LABEL: Readonly<Record<BatteryTestItem['id'], string>> = {
  rest: 'Batería en reposo',
  crank: 'Tensión al arrancar',
  idle: 'Carga al ralentí',
  load: 'Carga con consumos'
};
const volts = (v: number, digits = 1): string => `${v.toFixed(digits).replace('.', ',')} V`;
const round2 = (v: number): number => Math.round(v * 100) / 100;
const item = (id: BatteryTestItem['id'], traffic: Traffic, measured: number | null, message: string): BatteryTestItem => ({ id, label: LABEL[id], traffic, measured, message });
const voltages = (samples: readonly VoltageSample[]): number[] => samples.flatMap((s) => (s.v === null ? [] : [s.v]));

/** Median with the engine confirmed stopped; null with fewer than MIN_SAMPLES readings. */
export function restVoltage(samples: readonly RestSample[]): number | null {
  const v = voltages(samples.filter((s) => s.rpm !== null && s.rpm < STOPPED_RPM));
  return v.length < MIN_SAMPLES ? null : round2(median(v));
}

/** Median difference adapter - ECU at rest; null when they were not read together. */
function sourceDifference(samples: readonly RestSample[]): number | null {
  const d = samples.flatMap((s) => (s.v === null || s.ecuV === null ? [] : [s.v - s.ecuV]));
  return d.length < MIN_SAMPLES ? null : median(d);
}

function evaluateRest(rest: number | null, o: BatteryTestOptions): BatteryTestItem {
  if (rest === null) return item('rest', 'grey', null, 'No medido: hacen falta lecturas con el contacto puesto y el motor parado.');
  const offset = o.batteryType === 'agm' ? T.agmRestOffset : 0;
  if (rest < o.profile.restAmber + offset) return item('rest', 'red', rest, `${volts(rest)}: muy descargada. Cárgala y repite; si vuelve a caer, haz que la comprueben.`);
  if (rest < o.profile.restGreen + offset) {
    return item('rest', 'amber', rest, `${volts(rest)}: carga baja. El contacto y las luces restan algo; recárgala con un trayecto largo o un cargador y repite.`);
  }
  if (!o.rested || rest > T.surfaceCharge + offset) {
    return item('rest', 'grey', rest, `${volts(rest)}, pero recién parado o cargado la batería marca de más. Repite tras al menos 2 horas parado.`);
  }
  return item('rest', 'green', rest, `${volts(rest)}: carga correcta.`);
}

/**
 * RF9. The lowest reading caught is an upper bound of the real minimum: low is reported whatever the
 * sampling, high only counts as good when the whole dip was covered.
 */
export function evaluateCrank(samples: readonly VoltageSample[], rest: number | null): BatteryTestItem {
  if (rest === null) return item('crank', 'grey', null, 'No medido: falta la tensión en reposo para reconocer el arranque.');
  const inDip = (s: VoltageSample): boolean => s.v !== null && s.v <= rest - T.crankDip;
  const first = samples.findIndex(inDip);
  if (first < 0) return item('crank', 'grey', null, 'No medido: el adaptador no llegó a leer durante el arranque, que dura menos de un segundo.');
  let last = first;
  samples.forEach((s, i) => {
    if (inDip(s)) last = i;
  });
  const dip = samples.slice(first, last + 1);
  const min = Math.min(...voltages(dip));
  if (min < T.crankAmber) return item('crank', 'red', min, `Cayó al menos hasta ${volts(min)}: batería floja, muy fría o con malas conexiones. Haz que la comprueben.`);
  if (min < T.crankGreen) return item('crank', 'amber', min, `Cayó al menos hasta ${volts(min)}: va justa, sobre todo con frío. Conviene comprobarla.`);
  const around = samples.slice(Math.max(0, first - 1), last + 2);
  const edges = first > 0 && last < samples.length - 1;
  const steady = around.every((s, i) => s.v !== null && (i === 0 || s.t - around[i - 1].t <= CRANK_MAX_GAP_MS));
  if (!edges || !steady || dip.length < CRANK_MIN_READS) {
    return item('crank', 'grey', min, `No medido: lo más bajo que se leyó fue ${volts(min)}, pero con tan pocas lecturas la caída real pudo ser mayor.`);
  }
  return item('crank', 'green', min, `Bajó a ${volts(min)} y se mantuvo por encima de ${volts(T.crankGreen, 0)}.`);
}

function chargeLevel(samples: readonly EngineSample[], p: VoltageProfile): number | null {
  const v = voltages(samples.filter((s) => s.rpm !== null && s.rpm >= RUNNING_RPM));
  if (v.length < MIN_SAMPLES) return null;
  return round2(p.chargeStatistic === 'median' ? median(v) : (sustainedMax(v, MIN_SAMPLES) as number));
}

const NOT_RUNNING = 'No medido: sin lecturas con el motor en marcha (si el start-stop lo paró, desactívalo y repite).';

function evaluateCharging(m: BatteryMeasurements, rest: number | null, o: BatteryTestOptions): BatteryTestItem[] {
  // An EFB or AGM battery comes with start-stop, and start-stop with energy management.
  const smart = o.profile.id === 'smart_alternator' || o.batteryType === 'efb' || o.batteryType === 'agm';
  const p = smart ? VOLTAGE_PROFILES.smart_alternator : o.profile;
  const levels = { idle: chargeLevel(m.idle, p), load: chargeLevel(m.load, p) };
  const charges = Math.max(levels.idle ?? 0, levels.load ?? 0) >= T.chargeSeen;
  return (['idle', 'load'] as const).map((id) => {
    const v = levels[id];
    if (v === null) return item(id, 'grey', null, NOT_RUNNING);
    if (v > p.chargeAmberMax) return item(id, 'red', v, `${volts(v)}: sobrecarga. Puede fallar el regulador del alternador; revísalo pronto.`);
    if (v > p.chargeGreenMax) return item(id, 'amber', v, `${volts(v)}: algo alta. Repite; si sigue así, revisa el regulador.`);
    if (smart) {
      if (v >= T.chargeSeen) return item(id, 'green', v, `${volts(v)}: el alternador está cargando.`);
      if (charges) return item(id, 'green', v, `${volts(v)}: baja a propósito; en el otro paso el alternador sí cargaba.`);
      if (id === 'load' && rest !== null && v < p.chargeAmberMin && v < rest - T.drainUnderRest) {
        return item(id, 'amber', v, `${volts(v)}, por debajo del reposo y con consumos: la batería está alimentando sola el coche. Repite; si se enciende el testigo de batería, revísalo.`);
      }
      return item(id, 'grey', v, `${volts(v)}: no concluyente. Un alternador inteligente deja de cargar a ratos si la batería está llena; no es una avería por sí solo.`);
    }
    // With consumers on the regulator may give a little less: the profile's amber minimum is enough there.
    const good = id === 'load' ? p.chargeAmberMin : p.chargeGreenMin;
    const fair = id === 'load' ? p.restGreen : p.chargeAmberMin;
    if (v >= good) return item(id, 'green', v, `${volts(v)}: el alternador está cargando.`);
    if (v >= fair) return item(id, 'amber', v, `${volts(v)}: carga floja. Repite; si sigue así, revisa la correa y el alternador.`);
    return item(id, 'red', v, `${volts(v)}: el alternador no parece cargar. Revísalo antes de un viaje largo.`);
  });
}

/** Pure evaluation; one `logDecision` per step. */
export function evaluateBatteryTest(m: BatteryMeasurements, o: BatteryTestOptions): BatteryTestResult {
  const rest = restVoltage(m.rest);
  const mismatch = m.source === 'adapter' ? sourceDifference(m.rest) : null;
  const untrusted = mismatch !== null && Math.abs(mismatch) > T.sourceMismatch;
  const checks = [evaluateRest(rest, o), evaluateCrank(m.crank, rest), ...evaluateCharging(m, rest, o)].map((c) =>
    untrusted && c.traffic === 'green'
      ? { ...c, traffic: 'grey' as const, message: `${c.measured === null ? '' : `${volts(c.measured)}. `}No concluyente: el adaptador y la centralita difieren en ${volts(Math.abs(mismatch))}.` }
      : c
  );
  for (const c of checks) {
    logDecision('battery_test', { rule: c.id, measured: c.measured, threshold: `${o.profile.id}/${o.batteryType}/${o.rested ? 'rested' : 'recent'}`, result: c.traffic, source: m.source, mismatch });
  }
  return { verdict: worstTraffic(checks.map((c) => c.traffic)), checks };
}

// ---------------------------------------------------------------- sequence

/** What the sequence needs from the active connector. */
export interface BatteryRequester extends ObdRequester {
  readSupplyVoltage(): Promise<number>;
}

export interface BatteryTestDeps {
  /** Runs `fn` as ONE transport operation; called once per read, so alerts can always get in between. */
  readonly withTransport: <R>(fn: (r: BatteryRequester) => Promise<R>) => Promise<R>;
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => number;
  /** Checked before every read; not null ends the test. */
  readonly stopReason: () => 'cancelled' | 'link_lost' | null;
  /** `progress` 0..1; null while waiting for the driver to start the engine. */
  readonly onProgress?: (phase: BatteryPhase, progress: number | null) => void;
}

export const BATTERY_TIMING = {
  restSamples: 8,
  engineSamples: 12,
  sampleIntervalMs: 1000,
  /** Time to start the engine once asked. */
  crankTimeoutMs: 45_000,
  /** While no dip is seen, the engine speed is checked this often (a start can be missed whole). */
  crankRpmEveryMs: 4000,
  /** Voltage back up for this long: the start is over. */
  crankSettledMs: 1500,
  /** Pause after a failed read, so a dead link does not spin. */
  failedReadPauseMs: 100,
  /** Right after starting the alternator is still ramping up. */
  idleLeadMs: 8000,
  /** Time to switch the consumers on. */
  loadLeadMs: 12_000
} as const;

/** Outside this it is not a 12 V supply but a misread. */
const plausible = (v: number): boolean => v >= 4 && v <= 18;
const ADAPTER_RESET = /LV RESET|adapter reset/;

class StopTest extends Error {
  constructor(readonly end: BatteryTestEnd) {
    super(end);
    Object.setPrototypeOf(this, StopTest.prototype);
  }
}

/**
 * Runs the steps against the car and returns everything that was read, also when the test ends early.
 * It never throws for a failed read (null sample).
 */
export async function runBatteryTest(deps: BatteryTestDeps): Promise<BatteryMeasurements> {
  const B = BATTERY_TIMING;
  const t0 = deps.now();
  const rest: RestSample[] = [];
  const crank: VoltageSample[] = [];
  const idle: EngineSample[] = [];
  const load: EngineSample[] = [];
  let source: VoltageSource | null = null;
  let adapterReset = false;

  const check = (): void => {
    const reason = deps.stopReason();
    if (reason) throw new StopTest(reason);
    if (adapterReset) throw new StopTest('adapter_reset');
  };
  const read = async (what: string, fn: (r: BatteryRequester) => Promise<number>): Promise<number | null> => {
    try {
      return await deps.withTransport(fn);
    } catch (error) {
      if (error instanceof Error && ADAPTER_RESET.test(error.message)) adapterReset = true;
      logWarn('battery_test', 'read failed', { what, ...errorMeta(error) });
      return null;
    }
  };
  const pid = (code: number, decode: (d: Buffer) => number) => async (r: BatteryRequester): Promise<number> => {
    const [resp] = await r.sendAll(Buffer.from([0x01, code]));
    return decode(parseMode01Response(resp, code));
  };
  const readRpm = (): Promise<number | null> => read('rpm', pid(0x0c, (d) => d.readUInt16BE(0) / 4));
  const readEcuVoltage = (): Promise<number | null> => read('pid42', pid(0x42, (d) => d.readUInt16BE(0) / 1000));
  const readVoltage = async (): Promise<number | null> => {
    const v = source === 'ecu' ? await readEcuVoltage() : await read('atrv', (r) => r.readSupplyVoltage());
    return v !== null && plausible(v) ? v : null;
  };
  const timed = async (): Promise<VoltageSample> => {
    const v = await readVoltage();
    return { t: deps.now() - t0, v };
  };

  const measureRest = async (): Promise<void> => {
    deps.onProgress?.('rest', 0);
    source = 'adapter';
    if ((await readVoltage()) === null) {
      check();
      source = 'ecu'; // the adapter does not know AT RV
      if ((await readVoltage()) === null) {
        check();
        source = null;
        throw new StopTest('no_voltage');
      }
    }
    for (let i = 0; i < B.restSamples; i++) {
      check();
      const s = await timed();
      const rpm = await readRpm();
      if (rpm !== null && rpm >= RUNNING_RPM) throw new StopTest('engine_running');
      rest.push({ ...s, rpm, ecuV: source === 'adapter' ? await readEcuVoltage() : null });
      deps.onProgress?.('rest', (i + 1) / B.restSamples);
      await deps.sleep(B.sampleIntervalMs);
    }
  };

  /** RF7: two reads in flight, so the next one is already queued when the current ends. */
  const measureCrank = async (): Promise<void> => {
    deps.onProgress?.('crank', null);
    const reference = restVoltage(rest);
    const start = deps.now();
    let dipSeen = false;
    let recoveredAt: number | null = null;
    let lastRpmAt = start;
    let queued: Promise<VoltageSample> = timed();
    try {
      for (;;) {
        check();
        const current = queued;
        queued = timed();
        const s = await current;
        crank.push(s);
        const low = s.v !== null && reference !== null && s.v <= reference - T.crankDip;
        if (low) {
          dipSeen = true;
          recoveredAt = null;
        } else if (dipSeen && s.v !== null) recoveredAt ??= deps.now();
        if (s.v === null) await deps.sleep(B.failedReadPauseMs);
        const now = deps.now();
        // Never during the dip: an rpm read there would cost the readings that matter.
        const due = dipSeen ? recoveredAt !== null && now - recoveredAt >= B.crankSettledMs : now - lastRpmAt >= B.crankRpmEveryMs;
        if (due) {
          lastRpmAt = now;
          const rpm = await readRpm();
          if (rpm !== null && rpm >= RUNNING_RPM) return;
          if (rpm !== null) dipSeen = false; // failed attempt, or a dip that was not a start: keep waiting
        }
        if (deps.now() - start >= B.crankTimeoutMs) throw new StopTest('not_started');
      }
    } finally {
      await queued; // nothing of this step stays in the queue
    }
  };

  const measureEngine = async (phase: 'idle' | 'load', into: EngineSample[], leadMs: number): Promise<void> => {
    const leadSteps = Math.ceil(leadMs / B.sampleIntervalMs);
    const total = leadSteps + B.engineSamples;
    deps.onProgress?.(phase, 0);
    for (let i = 0; i < total; i++) {
      check();
      if (i >= leadSteps) into.push({ ...(await timed()), rpm: await readRpm() });
      deps.onProgress?.(phase, (i + 1) / total);
      await deps.sleep(B.sampleIntervalMs);
    }
  };

  let end: BatteryTestEnd = 'completed';
  try {
    await measureRest();
    await measureCrank();
    await measureEngine('idle', idle, B.idleLeadMs);
    await measureEngine('load', load, B.loadLeadMs);
    check();
  } catch (error) {
    if (!(error instanceof StopTest)) throw error;
    end = error.end;
  }
  logInfo('battery_test', 'finished', { end, source, rest: rest.length, crank: crank.length, idle: idle.length, load: load.length });
  return { end, source, rest, crank, idle, load };
}

// ---------------------------------------------------------------- texts

export const BATTERY_STEP_TEXT: Readonly<Record<BatteryPhase, { title: string; instruction: string }>> = {
  rest: { title: 'Paso 1 de 4 · Contacto', instruction: 'Pon el contacto sin arrancar, con luces, radio y ventilador apagados.' },
  crank: { title: 'Paso 2 de 4 · ARRANCA AHORA', instruction: 'Arranca el motor y déjalo al ralentí.' },
  idle: { title: 'Paso 3 de 4 · Ralentí', instruction: 'Deja el motor al ralentí, sin consumos. Si el coche tiene start-stop, desactívalo.' },
  load: { title: 'Paso 4 de 4 · Consumos', instruction: 'Enciende las luces, el ventilador al máximo y la luneta térmica, y déjalos hasta el final.' }
};

/** Shown above the result when the test did not run to the end (null: it did, or there is nothing to add). */
export const BATTERY_END_TEXT: Readonly<Record<BatteryTestEnd, string | null>> = {
  completed: null,
  cancelled: 'Prueba cancelada. No se ha guardado nada.',
  link_lost: 'Se ha perdido la conexión con el adaptador. Solo cuenta lo medido hasta ese momento.',
  adapter_reset: 'El adaptador se ha reiniciado por la bajada de tensión. Desconecta y vuelve a conectar antes de seguir usando la app.',
  engine_running: 'El motor ya estaba en marcha. Apágalo, pon solo el contacto y empieza de nuevo.',
  not_started: 'No se ha visto arrancar el motor. Solo cuenta la medida en reposo.',
  no_voltage: 'Ni el adaptador ni la centralita dan la tensión de la batería, así que la prueba no se puede hacer.'
};

/** Ends after which there is something to evaluate. */
export const hasBatteryResult = (m: BatteryMeasurements): boolean =>
  m.end !== 'cancelled' && m.end !== 'engine_running' && m.end !== 'no_voltage' && m.rest.length > 0;

export const BATTERY_TEST_DISCLAIMER =
  'Hazla aparcado, en punto muerto, con el freno de mano y al aire libre: el motor estará en marcha. ' +
  'Los umbrales son generales para baterías de 12 V y no están comprobados en este coche. El adaptador mide la tensión en la toma OBD, no en los bornes. ' +
  'El arranque dura menos de un segundo y el adaptador puede no captarlo: entonces sale «No disponible», que no significa que esté bien. ' +
  'Un taller mide la batería con un comprobador específico.';
