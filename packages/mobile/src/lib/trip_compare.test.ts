import {
  MIN_SPACING_MS,
  PAIR_MAX_GAP_MS,
  compareTrips,
  comparisonSummary,
  differenceText,
  isComparable,
  nearestValue,
  type CompareSignal,
  type TimedValue
} from './trip_compare';

/** [rpm, speed, load] held for a while. */
type State = readonly [number, number, number];
const IDLE: State = [800, 0, 20];
const TOWN: State = [1800, 40, 45];
const ROAD: State = [2000, 80, 50];
const MOTORWAY: State = [2700, 120, 70];

interface Options {
  readonly coolant?: number;
  readonly everyMs?: number;
  /** MAP as a function of the state, plus an even wobble. */
  readonly map?: (s: State) => number;
}

const signal = (ref: string, unit: string, points: TimedValue[], decimals = 0): CompareSignal => ({ ref, name: ref, unit, decimals, points });

/** Synthetic trip: each state lasts `seconds`; axes every second, MAP every `everyMs`. */
function trip(states: readonly (readonly [State, number])[], { coolant = 90, everyMs = 8000, map = (s) => 20 + s[2] }: Options = {}): CompareSignal[] {
  const axes: Record<string, TimedValue[]> = { rpm: [], speed: [], load: [], coolant: [], map: [] };
  let t = 0;
  let nextMap = 400;
  for (const [state, seconds] of states) {
    for (let i = 0; i < seconds; i++, t += 1000) {
      axes.rpm.push({ t, v: state[0] });
      axes.speed.push({ t, v: state[1] });
      axes.load.push({ t, v: state[2] });
      axes.coolant.push({ t, v: coolant });
      if (t >= nextMap) {
        axes.map.push({ t: t + 300, v: map(state) + ((axes.map.length % 3) - 1) });
        nextMap = t + everyMs;
      }
    }
  }
  return [
    signal('PID:0C', 'rpm', axes.rpm),
    signal('PID:0D', 'km/h', axes.speed),
    signal('PID:04', '%', axes.load),
    signal('PID:05', '°C', axes.coolant),
    signal('PID:0B', 'kPa', axes.map)
  ];
}
const find = (list: readonly { ref: string }[]) => list.find((d) => d.ref === 'PID:0B');

describe('nearestValue', () => {
  const p = [{ t: 1000, v: 1 }, { t: 5000, v: 5 }];
  it('takes the closest reading on either side, within the gap', () => {
    expect(nearestValue(p, 2000, 3000)).toBe(1);
    expect(nearestValue(p, 4500, 3000)).toBe(5);
    expect(nearestValue(p, 5000 + PAIR_MAX_GAP_MS, PAIR_MAX_GAP_MS)).toBe(5);
  });
  it('is null further away than the gap or without readings', () => {
    expect(nearestValue(p, 5001 + PAIR_MAX_GAP_MS, PAIR_MAX_GAP_MS)).toBeNull();
    expect(nearestValue([], 0, 1000)).toBeNull();
  });
});

describe('compareTrips (SPEC 0087 AC1-AC3)', () => {
  it('the same car on a different mix of roads shows no difference', () => {
    const a = trip([[IDLE, 100], [TOWN, 600], [ROAD, 60], [MOTORWAY, 60]]);
    const b = trip([[IDLE, 60], [TOWN, 60], [ROAD, 100], [MOTORWAY, 900]]);
    const mean = (t: CompareSignal[]) => t[4].points.reduce((s, x) => s + x.v, 0) / t[4].points.length;
    expect(mean(b) - mean(a)).toBeGreaterThan(10); // plain averages would call it a change
    const c = compareTrips(a, b);
    expect(c.different).toEqual([]);
    expect(find(c.similar)).toBeDefined();
    expect(comparisonSummary(c)).toMatch(/^Sin diferencias claras/);
  });

  it('a shift inside the same bins is reported with its sign and values', () => {
    const states = [[IDLE, 100], [TOWN, 200], [ROAD, 200]] as const;
    const a = trip(states);
    const b = trip(states, { map: (s) => 30 + s[2] });
    const up = compareTrips(a, b).different[0];
    expect(up).toMatchObject({ ref: 'PID:0B', sharedBins: 3 });
    expect(up.effect).toBeGreaterThan(1);
    expect(up.b - up.a).toBeCloseTo(10, 0);
    expect(compareTrips(b, a).different[0].effect).toBeLessThan(-1);
  });

  it('opposite shifts in different bins are not a clear difference', () => {
    const states = [[TOWN, 200], [ROAD, 100]] as const;
    const c = compareTrips(trip(states), trip(states, { map: (s) => 20 + s[2] + (s === TOWN ? 20 : -20) }));
    expect(c.different).toEqual([]);
  });

  it('a difference under the smallest worth a mention is not reported, however steady the signal', () => {
    const states = [[TOWN, 200], [ROAD, 200]] as const;
    expect(compareTrips(trip(states), trip(states, { map: (s) => 21.5 + s[2] })).different).toEqual([]);
  });

  it.each([
    ['no shared bins', trip([[TOWN, 300], [IDLE, 100]]), trip([[MOTORWAY, 300]])],
    ['a single shared bin', trip([[TOWN, 300]]), trip([[TOWN, 300]], { map: () => 200 })],
    ['too few samples per bin', trip([[TOWN, 30], [ROAD, 30]]), trip([[TOWN, 30], [ROAD, 30]], { map: () => 200 })],
    ['a cold engine against a warm one', trip([[TOWN, 300], [ROAD, 300]], { coolant: 40 }), trip([[TOWN, 300], [ROAD, 300]], { map: () => 200 })]
  ])('says there is not enough data with %s', (_, a, b) => {
    const c = compareTrips(a, b);
    expect(find(c.different)).toBeUndefined();
    expect(find(c.similar)).toBeUndefined();
    expect(find(c.insufficient)).toBeDefined();
  });

  it('a burst of readings counts as few observations', () => {
    const states = [[TOWN, 15], [ROAD, 15]] as const; // 15 readings per bin, but only 3 of them 5 s apart
    expect(MIN_SPACING_MS).toBe(5000);
    const c = compareTrips(trip(states, { everyMs: 1000 }), trip(states, { everyMs: 1000, map: () => 200 }));
    expect(find(c.insufficient)).toBeDefined();
  });

  it('drops samples without rpm, speed and load close in time', () => {
    const states = [[TOWN, 300], [ROAD, 300]] as const;
    const sparse = trip(states).map((s) => (s.ref === 'PID:04' ? { ...s, points: s.points.filter((p) => p.t % 60_000 === 0) } : s));
    expect(find(compareTrips(sparse, trip(states, { map: () => 200 })).insufficient)).toBeDefined();
  });

  it('drops samples taken with the engine off', () => {
    const off: State = [0, 0, 0];
    expect(compareTrips(trip([[off, 600]]), trip([[off, 600]], { map: () => 200 })).problem).toBe('no_shared_bins');
  });

  it('explains a trip that lacks an axis', () => {
    const a = trip([[TOWN, 300], [ROAD, 300]]);
    const c = compareTrips(a, a.filter((s) => s.ref !== 'PID:0D'));
    expect(c.problem).toBe('missing_axis');
    expect(comparisonSummary(c)).toMatch(/No hay datos suficientes/);
  });
});

describe('what is compared and how it reads', () => {
  it('leaves out the axes, the fuel level, the pedal and units without a meaning here', () => {
    expect(isComparable({ ref: 'PID:0B', unit: 'kPa' })).toBe(true);
    expect(isComparable({ ref: 'DID:159F', unit: 'MPa' })).toBe(true);
    expect(isComparable({ ref: 'PID:0C', unit: 'rpm' })).toBe(false);
    expect(isComparable({ ref: 'PID:2F', unit: '%' })).toBe(false);
    expect(isComparable({ ref: 'PID:49', unit: '%' })).toBe(false);
    expect(isComparable({ ref: 'DID:2203@714', unit: 'km' })).toBe(false);
  });

  it('formats values in Spanish', () => {
    const base = { ref: 'x', name: 'x', decimals: 0, effect: 2, sharedBins: 2 };
    expect(differenceText({ ...base, unit: 'V', a: 14.12, b: 13.5 })).toBe('14,1 → 13,5 V (−0,6)');
    expect(differenceText({ ...base, unit: '%', a: 1, b: 7 })).toBe('1 → 7 % (+6)');
    const one = { different: [{ ...base, unit: '%', a: 1, b: 7 }], similar: [], insufficient: [], problem: null };
    expect(comparisonSummary(one)).toBe('1 señal distinta de 1 comparadas.');
  });
});
