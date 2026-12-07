import {
  doneRanges,
  estimateSweepSeconds,
  formatSweepEstimate,
  InvalidSweepRangeError,
  mergeRanges,
  moveUnitFirst,
  orderSweepUnits,
  parseCustomRange,
  planSweep,
  plannedRequests,
  validateCustomRange,
  type SweepProgress
} from '@/application/services/did_sweep_plan';
import { COMMON_SWEEP_RANGES, DEFAULT_SWEEP_RANGES, defaultRangesFor, EXCLUDED_SWEEP_DIDS } from '@/config/did_sweep_ranges';

const progress = (ecu: string, start: number, end: number, doneUntil: number): SweepProgress => ({
  ecu,
  start,
  end,
  doneUntil,
  startedAt: 1,
  updatedAt: 2
});

const rangesOf = (units: string[]): Record<string, ReturnType<typeof defaultRangesFor>> =>
  Object.fromEntries(units.map((u) => [u, defaultRangesFor(u)]));

/** Oracle computed from the config itself (§14), not by hand. */
function expectedCount(ecu: string): number {
  const all = new Set<number>();
  for (const r of defaultRangesFor(ecu)) for (let d = r.start; d <= r.end; d++) if (!EXCLUDED_SWEEP_DIDS.has(d)) all.add(d);
  return all.size;
}

describe('SPEC 0065 AC1 planSweep', () => {
  it.each(['7E0', '714', '710', '746', '713', '712', '715', '7E1'])('default plan of %s: every DID of its ranges once, chunks of at most 256 aligned to 0x100', (ecu) => {
    const plan = planSweep([ecu], rangesOf([ecu]), []);
    expect(plannedRequests(plan, ecu)).toBe(expectedCount(ecu));
    for (const c of plan) {
      expect(c.ecu).toBe(ecu);
      expect(c.ids.length).toBeLessThanOrEqual(256);
      expect(c.start >> 8).toBe(c.end >> 8);
      expect(c.ids.every((d) => d >= c.start && d <= c.end)).toBe(true);
    }
    const ids = plan.flatMap((c) => c.ids);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('engine plan covers the research ranges and the common ones, and nothing else', () => {
    const plan = planSweep(['7E0'], rangesOf(['7E0']), []);
    const starts = plan.map((c) => c.start);
    expect(starts).toEqual(expect.arrayContaining([0x0400, 0x0600, 0x1000, 0x1b00, 0x2000, 0x2c00, 0x3800, 0x4600, 0x4e00, 0x5800, 0xf180, 0xf400]));
    expect(starts).not.toContain(0x1c00);
    expect(starts).not.toContain(0x0000);
    expect(plan.find((c) => c.start === 0xf180)?.end).toBe(0xf1ff);
  });

  it('a unit without its own ranges gets the common ones only', () => {
    expect(DEFAULT_SWEEP_RANGES['7E1']).toBeUndefined();
    const plan = planSweep(['7E1'], rangesOf(['7E1']), []);
    const common = COMMON_SWEEP_RANGES.reduce((n, r) => n + r.end - r.start + 1, 0) - 2; // F18C, F190 excluded
    expect(plannedRequests(plan)).toBe(common);
  });

  it('excludes the identifying DIDs F18C, F17C and F190 even from a custom range', () => {
    const plan = planSweep(['714'], { '714': [] }, [], { custom: [{ ecu: '714', start: 0xf170, end: 0xf19f }] });
    const ids = plan.flatMap((c) => c.ids);
    expect(ids).not.toContain(0xf18c);
    expect(ids).not.toContain(0xf17c);
    expect(ids).not.toContain(0xf190);
    expect(ids).toHaveLength(0x30 - 3);
  });

  it('skips DIDs already probed in a previous run, unless rescan', () => {
    const ranges = { '714': [{ start: 0x2200, end: 0x22ff }] };
    const done = [progress('714', 0x2200, 0x22ff, 0x2210)];
    const resumed = planSweep(['714'], ranges, done);
    expect(resumed[0].ids[0]).toBe(0x2211);
    expect(plannedRequests(resumed)).toBe(0x22ff - 0x2211 + 1);
    expect(plannedRequests(planSweep(['714'], ranges, done, { rescan: true }))).toBe(256);
    expect(planSweep(['714'], ranges, [progress('714', 0x2200, 0x22ff, 0x22ff)])).toEqual([]);
  });

  it('progress of another unit does not count', () => {
    const plan = planSweep(['714'], { '714': [{ start: 0x2200, end: 0x22ff }] }, [progress('710', 0x2200, 0x22ff, 0x22ff)]);
    expect(plannedRequests(plan)).toBe(256);
  });

  it('a custom range overlapping a default range is planned once and split at 0x100 boundaries', () => {
    const plan = planSweep(['714'], { '714': [{ start: 0x2200, end: 0x22ff }] }, [], { custom: [{ ecu: '714', start: 0x2280, end: 0x237f }] });
    expect(plan.map((c) => [c.start, c.end])).toEqual([
      [0x2200, 0x22ff],
      [0x2300, 0x237f]
    ]);
    expect(plannedRequests(plan)).toBe(0x180);
  });

  it('keeps the units order and plans a unit once', () => {
    const plan = planSweep(['714', '7E0', '714'], rangesOf(['714', '7E0']), []);
    const order = [...new Set(plan.map((c) => c.ecu))];
    expect(order).toEqual(['714', '7E0']);
  });
});

describe('SPEC 0065 AC1 custom range bounds', () => {
  it('accepts up to 0x1000 DIDs', () => {
    expect(validateCustomRange({ ecu: '714', start: 0x1000, end: 0x1fff })).toEqual({ ecu: '714', start: 0x1000, end: 0x1fff });
    expect(parseCustomRange('70e', '1900', '19ff')).toEqual({ ecu: '70E', start: 0x1900, end: 0x19ff });
  });

  it.each([
    ['more than 0x1000 DIDs', { ecu: '714', start: 0x1000, end: 0x2000 }],
    ['inverted', { ecu: '714', start: 0x2000, end: 0x1fff }],
    ['above FFFF', { ecu: '714', start: 0xfff0, end: 0x10000 }],
    ['negative', { ecu: '714', start: -1, end: 4 }],
    ['bad unit', { ecu: '71', start: 0, end: 4 }]
  ])('rejects %s', (_label, range) => {
    expect(() => validateCustomRange(range)).toThrow(InvalidSweepRangeError);
  });

  it('rejects non-hex text', () => {
    expect(() => parseCustomRange('714', 'zz', '11FF')).toThrow(InvalidSweepRangeError);
    expect(() => parseCustomRange('714', '12345', '11FF')).toThrow(InvalidSweepRangeError);
  });
});

describe('SPEC 0065 resume state helpers', () => {
  it('mergeRanges joins overlapping and adjacent ranges', () => {
    expect(mergeRanges([{ start: 10, end: 20 }, { start: 0, end: 9 }, { start: 30, end: 40 }, { start: 35, end: 50 }])).toEqual([
      { start: 0, end: 20 },
      { start: 30, end: 50 }
    ]);
  });

  it('doneRanges ignores rows with nothing done and clamps to the chunk end', () => {
    expect(
      doneRanges([progress('714', 0x2200, 0x22ff, 0x21ff), progress('714', 0x2300, 0x23ff, 0x2400), progress('714', 0x1000, 0x10ff, 0x1001)], '714')
    ).toEqual([
      { start: 0x1000, end: 0x1001 },
      { start: 0x2300, end: 0x23ff }
    ]);
  });
});

describe('SPEC 0065 RF6 estimate', () => {
  it('requests × 0.12 s, rounded up and formatted', () => {
    expect(estimateSweepSeconds(256)).toBe(31);
    expect(formatSweepEstimate(31)).toBe('≈ 31 s');
    expect(formatSweepEstimate(estimateSweepSeconds(expectedCount('714')))).toBe('≈ 3 min'); // 1,662 requests
    expect(formatSweepEstimate(3600)).toBe('≈ 1 h');
    expect(formatSweepEstimate(5400)).toBe('≈ 1 h 30 min');
  });
});

describe('SPEC 0071 AC2 orderSweepUnits', () => {
  const units = ['7E0', '70B', '710', '712', '713', '714', '715', '746', '767'];
  const remaining = { '7E0': 13950, '70B': 896, '710': 2174, '712': 896, '713': 1662, '714': 1662, '715': 896, '746': 2174, '767': 1152 };

  it('default order first, then the rest by fewest pending, the engine last', () => {
    expect(orderSweepUnits(units, remaining)).toEqual(['714', '710', '746', '713', '712', '715', '70B', '767', '7E0']);
  });

  it('a configured order wins, the engine included; unknown and absent names are ignored', () => {
    expect(orderSweepUnits(units, remaining, ['7e0', '999', '746', '7E0'])).toEqual(['7E0', '746', '70B', '712', '715', '767', '713', '714', '710']);
    expect(orderSweepUnits(['7E0', '714'], remaining, [])).toEqual(['714', '7E0']);
  });

  it('moveUnitFirst puts a unit at the front without duplicates', () => {
    expect(moveUnitFirst(['714', '710', '746'], '746')).toEqual(['746', '714', '710']);
    expect(moveUnitFirst(['714'], '7e0')).toEqual(['7E0', '714']);
  });
});
