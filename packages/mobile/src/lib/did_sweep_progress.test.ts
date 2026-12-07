import { defaultRangesFor, EXCLUDED_SWEEP_DIDS } from '@/config/did_sweep_ranges';
import type { SweepProgress } from '@/application/services/did_sweep_plan';
import { hitCountsByUnit, rangeSummary, shortUnitName, sweepSummaryLine, sweepUnitRows, unitProgress } from '@/lib/did_sweep_progress';

/** SPEC 0071 AC3 — discovered vs pending per unit. Oracles computed from the range table (§14). */
function plannedOracle(ecu: string): number {
  const dids = new Set<number>();
  for (const r of defaultRangesFor(ecu)) for (let d = r.start; d <= r.end; d++) if (!EXCLUDED_SWEEP_DIDS.has(d)) dids.add(d);
  return dids.size;
}

const row = (ecu: string, start: number, doneUntil: number, end = start | 0xff): SweepProgress => ({ ecu, start, end, doneUntil, startedAt: 1, updatedAt: 2 });

/** Progress rows that cover every default chunk of `ecu` completely. */
function complete(ecu: string): SweepProgress[] {
  const out: SweepProgress[] = [];
  for (const r of defaultRangesFor(ecu)) for (let s = r.start; s <= r.end; s = (s | 0xff) + 1) out.push(row(ecu, s, Math.min(s | 0xff, r.end), Math.min(s | 0xff, r.end)));
  return out;
}

describe('unitProgress', () => {
  it('planned = default ranges minus identifying DIDs; nothing done = 0 %', () => {
    for (const ecu of ['714', '7E0', '712', '70A']) expect(unitProgress(ecu, [])).toEqual({ planned: plannedOracle(ecu), done: 0, pct: 0 });
  });

  it('done = DIDs of the plan covered by progress rows; pct floors, 100 only when nothing is pending', () => {
    const planned = plannedOracle('714');
    const p = unitProgress('714', [row('714', 0x1000, 0x10ff), row('714', 0x2000, 0x207f)]);
    expect(p.done).toBe(256 + 128);
    expect(p.pct).toBe(Math.floor((384 * 100) / planned));
    const all = complete('714');
    expect(unitProgress('714', all)).toEqual({ planned, done: planned, pct: 100 });
    // one DID short of complete is still 99 %
    const almost = all.map((r) => (r.start === 0x2600 ? { ...r, doneUntil: 0x26fe } : r));
    expect(unitProgress('714', almost).pct).toBe(99);
  });

  it('progress outside the plan (custom ranges) and other units does not count; overlaps count once', () => {
    const p = unitProgress('714', [row('714', 0x5000, 0x50ff), row('710', 0x1000, 0x10ff), row('714', 0x1000, 0x10ff), row('714', 0x1000, 0x107f)]);
    expect(p.done).toBe(256);
  });
});

describe('sweepUnitRows', () => {
  it('present units in sweep order with states; stored units not found are «No presente»', () => {
    const rows = sweepUnitRows({
      present: ['7E0', '746', '714', '710'],
      progress: [...complete('714'), row('746', 0x0800, 0x0810), row('715', 0x2300, 0x23ff)],
      hitCounts: { '714': 3 },
      runningEcu: '710'
    });
    expect(rows.map((r) => [r.ecu, r.state])).toEqual([
      ['714', 'done'],
      ['710', 'running'],
      ['746', 'running'],
      ['7E0', 'pending'],
      ['715', 'absent']
    ]);
    expect(rows[0]).toMatchObject({ pct: 100, hits: 3, shortName: 'Cuadro', name: 'Cuadro de instrumentos (714)' });
    expect(rows[2].hits).toBe(0);
  });

  it('hitCountsByUnit groups by unit, case-insensitive', () => {
    expect(hitCountsByUnit([{ ecu: '714' }, { ecu: '7e0' }, { ecu: '7E0' }])).toEqual({ '714': 1, '7E0': 2 });
  });
});

describe('sweepSummaryLine', () => {
  it('up to three units listed one by one', () => {
    const rows = sweepUnitRows({ present: ['7E0', '714'], progress: [...complete('714'), row('7E0', 0x1000, 0x10ff)], hitCounts: {} });
    const motor = unitProgress('7E0', [row('7E0', 0x1000, 0x10ff)]).pct;
    expect(sweepSummaryLine(rows)).toBe(`Exploración: Cuadro 100 % · Motor ${motor} %`);
  });

  it('more units: completed counted, running ones listed first', () => {
    const rows = sweepUnitRows({
      present: ['7E0', '714', '710', '746', '713'],
      progress: [...complete('714'), ...complete('710'), row('7E0', 0x1000, 0x10ff)],
      hitCounts: {}
    });
    const motor = unitProgress('7E0', [row('7E0', 0x1000, 0x10ff)]).pct;
    expect(sweepSummaryLine(rows)).toBe(`Exploración: 2/5 completas · Motor ${motor} % · Clima 0 %`);
  });

  it('nothing present: no line; unknown unit names fall back to the address', () => {
    expect(sweepSummaryLine([])).toBeNull();
    expect(shortUnitName('7c1')).toBe('7C1');
  });
});

describe('rangeSummary', () => {
  it('lists partial ranges and ranges with hits, counts quiet complete and untouched ones', () => {
    const progress = [row('714', 0x1000, 0x10ff), row('714', 0x2000, 0x20ff), row('714', 0x2200, 0x227f)];
    const s = rangeSummary('714', progress, [{ ecu: '714', did: '2005' }, { ecu: '7E0', did: '2201' }]);
    expect(s.lines).toEqual(['0x2000-0x20FF: 100 %, 1 respuesta', '0x2200-0x22FF: 50 %']);
    expect(s.quietComplete).toBe(1);
    // 714 plan: 10xx, 20xx, 22xx, 26xx, F180-F1FF, 04xx, 06xx = 7 chunks, 3 started
    expect(s.untouched).toBe(4);
    expect(s.more).toBe(0);
  });

  it('caps the lines and says how many more', () => {
    const progress = Array.from({ length: 12 }, (_, i) => row('7E0', (0x10 + i) << 8, ((0x10 + i) << 8) + 0x10));
    const s = rangeSummary('7E0', progress, [], 8);
    expect(s.lines).toHaveLength(8);
    expect(s.more).toBe(4);
  });
});
