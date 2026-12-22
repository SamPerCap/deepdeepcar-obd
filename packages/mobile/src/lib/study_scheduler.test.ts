import { STUDY_MEDIUM_REFS, planStudyGroups } from './study_plan';
import { DROP_AFTER_FAILS, STUDY_CRITICAL_MS, STUDY_MEDIUM_MS, StudyScheduler, TARGET_READS } from './study_scheduler';

const EPOCH = 1.797e12;
const CRITICAL = ['PID:0D', 'DID:113F'];
const CANDIDATES = [
  ...Array.from({ length: 45 }, (_, i) => `DID:${(0x1200 + i).toString(16).toUpperCase()}`),
  ...Array.from({ length: 15 }, (_, i) => `DID:${(0x2200 + i).toString(16).toUpperCase()}@714`)
];
const make = (startAt = 0, groups = planStudyGroups(CANDIDATES, {})): StudyScheduler =>
  new StudyScheduler({ startAt, critical: CRITICAL, block: ['PID:0C', 'PID:0B'], medium: STUDY_MEDIUM_REFS, groups });

/** One read every 1000 / sps ms, always answered unless `fails`. */
function simulate(s: StudyScheduler, startAt: number, sps: number, minutes: number, fails: (ref: string) => boolean = () => false): [string, number][] {
  const reads: [string, number][] = [];
  const step = Math.round(1000 / sps);
  let t = startAt;
  let n = 0;
  while (t < startAt + minutes * 60_000) {
    const { batch, waitMs } = s.next(t);
    if (batch.length === 0) t += waitMs;
    for (const ref of batch) {
      s.markRead(ref, t);
      reads.push([ref, t - startAt]);
      t += step;
      s.observe(ref, !fails(ref), n++);
    }
  }
  return reads;
}
const maxGap = (reads: [string, number][], ref: string, end: number): number => {
  const ts = [0, ...reads.filter(([r]) => r === ref).map(([, t]) => t), end];
  return Math.max(...ts.slice(1).map((t, i) => t - ts[i]));
};

describe('StudyScheduler (SPEC 0083)', () => {
  it.each([
    [1.3, 2],
    [2.0, 3]
  ])('AC1: at %s signals/s a 40-minute trip finishes at least %s groups, with rpm beside every study read', (sps, groups) => {
    const s = make(EPOCH);
    const reads = simulate(s, EPOCH, sps, 40);
    const done = s.groups().filter((g) => g.endMs !== null);
    expect(done.length).toBeGreaterThanOrEqual(groups);
    for (const g of done) for (const ref of g.refs) expect(reads.filter(([r]) => r === ref).length).toBeGreaterThanOrEqual(TARGET_READS);
    reads.forEach(([ref], i) => {
      if (CANDIDATES.includes(ref)) expect(reads.slice(Math.max(0, i - 5), i).map(([r]) => r)).toContain('PID:0C');
    });
    for (const ref of CRITICAL) expect(maxGap(reads, ref, 40 * 60_000)).toBeLessThanOrEqual(15_000);
    for (const ref of STUDY_MEDIUM_REFS) expect(maxGap(reads, ref, 40 * 60_000)).toBeLessThanOrEqual(STUDY_MEDIUM_MS + 60_000);
  });

  it('AC2: the pattern does not depend on the clock origin', () => {
    expect(simulate(make(0), 0, 1.3, 10)).toEqual(simulate(make(EPOCH), EPOCH, 1.3, 10));
  });

  it('a block holds the references and up to 4 codes of one header', () => {
    const s = make();
    simulate(s, 0, 2, 1);
    for (let t = 60_000; t < 200_000; t += 500) {
      const { batch } = s.next(t);
      const study = batch.filter((r) => CANDIDATES.includes(r));
      for (const r of batch) s.markRead(r, t);
      if (study.length === 0) continue;
      expect(batch.slice(0, 2)).toEqual(['PID:0C', 'PID:0B']);
      expect(study.length).toBeLessThanOrEqual(4);
      expect(new Set(study.map((r) => r.split('@')[1])).size).toBe(1);
    }
  });

  it('AC4: a code that always fails is dropped and does not block its group', () => {
    const s = make(0, [['DID:1200', 'DID:1201'], ['DID:1202']]);
    const reads = simulate(s, 0, 5, 10, (r) => r === 'DID:1200');
    expect(reads.filter(([r]) => r === 'DID:1200').length).toBeLessThanOrEqual(DROP_AFTER_FAILS * 2);
    expect(s.groups()[0].endMs).not.toBeNull();
    expect(s.groups()[1].refs).toEqual(['DID:1202']);
  });

  it('three failures that are not in a row do not drop a code', () => {
    const s = make(0, [['DID:1200']]);
    for (const ok of [false, false, true, false, false]) s.observe('DID:1200', ok, 1);
    expect(s.next(0).batch.length).toBeGreaterThan(0);
    expect(s.progress().group).toBe(1);
    expect(s.activeCount()).toBe(1 + 2 + 2 + STUDY_MEDIUM_REFS.length);
  });

  it('AC4: a reconnect revives skipped codes and keeps the group and its counts', () => {
    const s = make(0, [['DID:1200', 'DID:1201'], ['DID:1202']]);
    for (let i = 0; i < 10; i++) s.observe('DID:1201', true, i);
    s.skip('DID:1200');
    const before = s.activeCount();
    s.unskipAll();
    expect(s.activeCount()).toBe(before + 1);
    expect(s.progress().group).toBe(1);
    expect(s.record()['DID:1201']).toEqual({ n: 10, changed: true });
  });

  it('a group whose codes were all skipped passes to the next one', () => {
    const s = make(0, [['DID:1200'], ['DID:1201']]);
    s.skip('DID:1200');
    simulate(s, 0, 5, 1);
    expect(s.groups().map((g) => g.refs[0]).slice(0, 2)).toEqual(['DID:1200', 'DID:1201']);
  });

  it('after the last group it starts over, and with every code gone it still reads the references', () => {
    const s = make(0, [['DID:1200']]);
    const reads = simulate(s, 0, 5, 5);
    expect(s.groups().length).toBeGreaterThan(1);
    expect(reads.filter(([r]) => r === 'DID:1200').length).toBeGreaterThan(TARGET_READS);
    const dead = make(0, [['DID:1200']]);
    dead.skip('DID:1200');
    const rest = simulate(dead, 0, 5, 2);
    expect(rest.some(([r]) => r === 'PID:0D')).toBe(true);
    expect(rest.some(([r]) => r === 'PID:0C')).toBe(true);
    expect(dead.groups()).toHaveLength(1);
  });

  it('reports progress and the record of what it read', () => {
    const s = make(0, [['DID:1200', 'DID:1201'], ['DID:1202']]);
    expect(s.progress()).toEqual({ group: 1, studied: 0, remaining: 3 });
    for (let i = 0; i < TARGET_READS; i++) s.observe('DID:1200', true, 7);
    s.observe('DID:1201', true, '0A');
    s.observe('PID:0C', true, 5);
    expect(s.progress()).toEqual({ group: 1, studied: 1, remaining: 2 });
    expect(s.record()).toEqual({ 'DID:1200': { n: TARGET_READS, changed: false }, 'DID:1201': { n: 1, changed: false } });
  });

  it('works without critical or medium references', () => {
    const s = new StudyScheduler({ startAt: 0, critical: [], block: [], medium: [], groups: [['DID:1200']] });
    expect(s.next(0).batch).toEqual(['DID:1200']);
    s.skip('DID:1200');
    expect(s.next(0)).toEqual({ batch: [], waitMs: expect.any(Number) });
    expect(s.criticalPeriod()).toBe(STUDY_CRITICAL_MS);
  });
});
