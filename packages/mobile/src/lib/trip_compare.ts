/**
 * SPEC 0087 A — two trips compared under like conditions. Pure (no IO, no catalog): the caller hands
 * decoded series. Idea from Caruspex `trip_compare.rs` (operating bins, difference in spreads); own code.
 *
 * A trip samples every signal at a different moment, so each sample is placed in an operating bin by the
 * engine speed, road speed and load read closest in time. Means are compared only inside the bins both
 * trips reached: a motorway trip against a town trip then shows no false difference. It says what
 * differs, never why.
 */
export const RPM_REF = 'PID:0C';
export const SPEED_REF = 'PID:0D';
export const LOAD_REF = 'PID:04';
export const COOLANT_REF = 'PID:05';

/** Longest time between a sample and the rpm / speed / load used to place it. */
export const PAIR_MAX_GAP_MS = 3_000;
/** Coolant changes slowly: only used to tell a cold engine from a warm one. */
export const COOLANT_MAX_GAP_MS = 60_000;
export const WARM_COOLANT_C = 70;
/** A bin with fewer samples in either trip says nothing. */
export const MIN_SAMPLES_PER_BIN = 5;
/** One shared bin can be a coincidence. */
export const MIN_SHARED_BINS = 2;
/** Samples of one signal closer than this are one observation (pinned signals are read every second). */
export const MIN_SPACING_MS = 5_000;
export const CLEAR_EFFECT = 1;
export const CLEAR_SHARE = 0.8;

const RUNNING_RPM = 500;
/** Upper edges (exclusive) of the bins; the last bin is open. */
const RPM_EDGES = [1500, 2200] as const;
const SPEED_EDGES = [50, 90] as const;
const LOAD_EDGES = [35, 65] as const;

export interface TimedValue {
  readonly t: number; // ms since trip start
  readonly v: number;
}

export interface CompareSignal {
  readonly ref: string;
  readonly name: string;
  readonly unit: string;
  readonly decimals: number;
  readonly points: readonly TimedValue[]; // chronological
}

export type CompareTrip = readonly CompareSignal[];

export interface SignalDifference {
  readonly ref: string;
  readonly name: string;
  readonly unit: string;
  readonly decimals: number;
  /** Means over the shared bins, both trips weighted alike. */
  readonly a: number;
  readonly b: number;
  /** b - a, in spreads of the signal inside a bin. */
  readonly effect: number;
  readonly sharedBins: number;
}

export type AxisProblem = 'missing_axis' | 'no_shared_bins';

export interface TripComparison {
  readonly different: readonly SignalDifference[];
  readonly similar: readonly SignalDifference[];
  /** Signals in both trips without enough data under like conditions. */
  readonly insufficient: readonly { readonly ref: string; readonly name: string }[];
  /** Why nothing could be compared, or null. */
  readonly problem: AxisProblem | null;
}

/**
 * Smallest difference worth a mention, by unit: about two steps of the usual sensor, or what the same
 * car repeats from day to day. A signal whose unit is not here is not compared (states, counters,
 * levels, distances, times).
 */
export const SMALLEST_DIFFERENCE: Readonly<Record<string, number>> = {
  '%': 3,
  '°C': 3,
  '°': 2,
  kPa: 3,
  bar: 0.5,
  MPa: 0.1,
  V: 0.2,
  mV: 20,
  A: 2,
  W: 50,
  Nm: 4,
  rpm: 50,
  'λ': 0.02,
  'g/s': 0.5,
  'L/h': 0.3
};
/** Large readings (rail pressure in kPa) need a relative floor as well. */
const SMALLEST_SHARE = 0.02;

/** The axes are alike inside a bin by construction; the fuel level depends on the last refill; the pedal is the driver, not the car. */
const NOT_COMPARED: ReadonlySet<string> = new Set([RPM_REF, SPEED_REF, LOAD_REF, 'PID:2F', 'PID:49', 'PID:4A', 'PID:4B', 'DID:102A', 'DID:102B']);

/** Pure: true when a difference in this signal would mean something. */
export function isComparable(signal: Pick<CompareSignal, 'ref' | 'unit'>): boolean {
  return !NOT_COMPARED.has(signal.ref) && SMALLEST_DIFFERENCE[signal.unit] !== undefined;
}

/** Value read closest to `t`, or null when it is further away than `maxGapMs`. `points` chronological. */
export function nearestValue(points: readonly TimedValue[], t: number, maxGapMs: number): number | null {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  const before = points[lo - 1];
  const after = points[lo];
  const best = !before ? after : !after ? before : after.t - t < t - before.t ? after : before;
  return best && Math.abs(best.t - t) <= maxGapMs ? best.v : null;
}

const binOf = (value: number, edges: readonly number[]): number => {
  const i = edges.findIndex((e) => value < e);
  return i < 0 ? edges.length : i;
};

type Axes = Readonly<Record<'rpm' | 'speed' | 'load' | 'coolant', readonly TimedValue[]>>;

/** Operating bin at `t`; null without a close reading of every axis or with the engine off. */
export function operatingBin(axes: Axes, t: number): string | null {
  const rpm = nearestValue(axes.rpm, t, PAIR_MAX_GAP_MS);
  const speed = nearestValue(axes.speed, t, PAIR_MAX_GAP_MS);
  const load = nearestValue(axes.load, t, PAIR_MAX_GAP_MS);
  const coolant = nearestValue(axes.coolant, t, COOLANT_MAX_GAP_MS);
  if (rpm === null || speed === null || load === null || coolant === null || rpm < RUNNING_RPM) return null;
  const heat = coolant >= WARM_COOLANT_C ? 'warm' : 'cold';
  if (speed < 1) return `${heat}:still:${binOf(rpm, RPM_EDGES)}`;
  return `${heat}:${binOf(rpm, RPM_EDGES)}:${binOf(speed, SPEED_EDGES)}:${binOf(load, LOAD_EDGES)}`;
}

/** Count, mean and sum of squared deviations (Welford). */
interface Bin {
  n: number;
  mean: number;
  m2: number;
}

function binned(signal: CompareSignal, axes: Axes): Map<string, Bin> {
  const bins = new Map<string, Bin>();
  let last = -Infinity;
  for (const { t, v } of signal.points) {
    if (!Number.isFinite(v) || t - last < MIN_SPACING_MS) continue;
    const key = operatingBin(axes, t);
    if (key === null) continue;
    last = t;
    const bin = bins.get(key) ?? { n: 0, mean: 0, m2: 0 };
    bin.n++;
    const off = v - bin.mean;
    bin.mean += off / bin.n;
    bin.m2 += off * (v - bin.mean);
    bins.set(key, bin);
  }
  return bins;
}

function axesOf(trip: CompareTrip): Axes | null {
  const points = (ref: string): readonly TimedValue[] => trip.find((s) => s.ref === ref)?.points ?? [];
  const axes = { rpm: points(RPM_REF), speed: points(SPEED_REF), load: points(LOAD_REF), coolant: points(COOLANT_REF) };
  return Object.values(axes).some((p) => p.length === 0) ? null : axes;
}

function difference(signal: CompareSignal, inA: ReadonlyMap<string, Bin>, inB: ReadonlyMap<string, Bin>): (SignalDifference & { clear: boolean }) | null {
  let weight = 0;
  let sumA = 0;
  let sumB = 0;
  let up = 0;
  let down = 0;
  let squares = 0;
  let freedom = 0;
  let sharedBins = 0;
  for (const [key, a] of inA) {
    const b = inB.get(key);
    if (!b || a.n < MIN_SAMPLES_PER_BIN || b.n < MIN_SAMPLES_PER_BIN) continue;
    const w = Math.min(a.n, b.n); // as much as the trip with fewer samples here can back
    sharedBins++;
    weight += w;
    sumA += w * a.mean;
    sumB += w * b.mean;
    if (b.mean > a.mean) up += w;
    else if (b.mean < a.mean) down += w;
    squares += a.m2 + b.m2;
    freedom += a.n + b.n - 2;
  }
  if (sharedBins < MIN_SHARED_BINS) return null;
  const a = sumA / weight;
  const b = sumB / weight;
  const smallest = Math.max(SMALLEST_DIFFERENCE[signal.unit], SMALLEST_SHARE * Math.max(Math.abs(a), Math.abs(b)));
  const effect = (b - a) / Math.max(Math.sqrt(squares / freedom), smallest);
  const oneWay = (effect > 0 ? up : down) / weight;
  const { ref, name, unit, decimals } = signal;
  return { ref, name, unit, decimals, a, b, effect, sharedBins, clear: Math.abs(effect) >= CLEAR_EFFECT && oneWay >= CLEAR_SHARE };
}

/** `a` = the older trip; a positive effect means higher in `b`. Clearest difference first. */
export function compareTrips(a: CompareTrip, b: CompareTrip): TripComparison {
  const pairs = a
    .filter(isComparable)
    .map((sa) => ({ sa, sb: b.find((s) => s.ref === sa.ref) }))
    .filter((p): p is { sa: CompareSignal; sb: CompareSignal } => p.sb !== undefined);
  const axesA = axesOf(a);
  const axesB = axesOf(b);
  const names = (list: typeof pairs) => list.map(({ sa }) => ({ ref: sa.ref, name: sa.name }));
  if (!axesA || !axesB) return { different: [], similar: [], insufficient: names(pairs), problem: 'missing_axis' };

  const compared: (SignalDifference & { clear: boolean })[] = [];
  const insufficient: { ref: string; name: string }[] = [];
  for (const { sa, sb } of pairs) {
    const d = difference(sa, binned(sa, axesA), binned(sb, axesB));
    if (d) compared.push(d);
    else insufficient.push({ ref: sa.ref, name: sa.name });
  }
  const strip = ({ clear: _clear, ...d }: SignalDifference & { clear: boolean }): SignalDifference => d;
  compared.sort((x, y) => Math.abs(y.effect) - Math.abs(x.effect));
  return {
    different: compared.filter((d) => d.clear).map(strip),
    similar: compared.filter((d) => !d.clear).map(strip),
    insufficient,
    problem: compared.length === 0 ? 'no_shared_bins' : null
  };
}

const PROBLEM_TEXT: Readonly<Record<AxisProblem, string>> = {
  missing_axis: 'No hay datos suficientes para comparar: a uno de los viajes le faltan lecturas de revoluciones, velocidad, carga o temperatura del motor.',
  no_shared_bins: 'No hay datos suficientes para comparar: los dos viajes no coinciden bastante tiempo en las mismas condiciones de conducción.'
};

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Spanish headline of the result. */
export function comparisonSummary(c: TripComparison): string {
  if (c.problem) return PROBLEM_TEXT[c.problem];
  const compared = c.different.length + c.similar.length;
  if (c.different.length === 0) return `Sin diferencias claras en ${plural(compared, 'señal comparada', 'señales comparadas')}.`;
  return `${plural(c.different.length, 'señal distinta', 'señales distintas')} de ${compared} comparadas.`;
}

const decimal = (n: number, digits: number): string => n.toFixed(digits).replace('.', ',').replace('-', '−');

/** «42,1 → 48,3 % (+6,2)». */
export function differenceText(d: SignalDifference): string {
  const digits = Math.max(d.decimals, SMALLEST_DIFFERENCE[d.unit] < 0.1 ? 2 : SMALLEST_DIFFERENCE[d.unit] < 1 ? 1 : 0);
  const delta = d.b - d.a;
  return `${decimal(d.a, digits)} → ${decimal(d.b, digits)} ${d.unit} (${delta >= 0 ? '+' : '−'}${decimal(Math.abs(delta), digits)})`;
}

export const TRIP_COMPARE_DISCLAIMER =
  'Compara solo los ratos en que los dos viajes iban en condiciones parecidas: revoluciones, velocidad, carga y motor frío o caliente. ' +
  'Cada lectura se empareja con otras tomadas como mucho 3 segundos antes o después. ' +
  'Una diferencia no es una avería: también cambian la temperatura exterior, el viento, las cuestas, el peso o el aire acondicionado, y un alternador inteligente cambia la tensión según lo cargada que esté la batería.';
