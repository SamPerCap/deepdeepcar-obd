import {
  CRITICAL_TARGET_MS,
  FAST_REFS,
  TIER_TARGET_MS,
  TripScheduler,
  planTierPeriods,
  tierFor,
  ThroughputMeter,
  type SchedulerSignal
} from './trip_scheduler';
import { pollTarget } from './poll_plan';

const sig = (ref: string, tier: SchedulerSignal['tier']): SchedulerSignal => ({ ref, tier });

/** Drives the scheduler with a fixed per-request latency; returns reads per ref and the batches. */
function simulate(s: TripScheduler, durationMs: number, latencyMs: number): { counts: Map<string, number>; batches: string[][] } {
  const counts = new Map<string, number>();
  const batches: string[][] = [];
  let now = 0;
  while (now < durationMs) {
    const { batch, waitMs } = s.next(now);
    if (batch.length === 0) {
      now += Math.max(1, waitMs);
      continue;
    }
    batches.push(batch);
    for (const ref of batch) {
      s.markRead(ref, now); // the read starts now
      now += latencyMs;
      counts.set(ref, (counts.get(ref) ?? 0) + 1);
    }
  }
  return { counts, batches };
}

describe('tierFor (RF2)', () => {
  it('puts the explicit fast list in fast', () => {
    for (const ref of ['PID:0C', 'PID:0D', 'PID:49', 'PID:44', 'PID:06']) expect(tierFor(ref, { vizKind: 'gauge', category: 'Motor' })).toBe('fast');
    expect(FAST_REFS.has('PID:0C')).toBe(true);
    // SPEC 0081: fuel rate, whatever its catalog entry says.
    expect(tierFor('DID:113F', { vizKind: 'line', category: 'Combustible' })).toBe('fast');
    expect(tierFor('PID:5E', undefined)).toBe('fast');
  });
  it('puts uncatalogued codes, value/state/bits and OBD monitoring in slow', () => {
    expect(tierFor('DID:0042', undefined)).toBe('slow');
    expect(tierFor('PID:1F', { vizKind: 'value', category: 'Vehículo' })).toBe('slow');
    expect(tierFor('PID:13', { vizKind: 'bits', category: 'Sensores O2' })).toBe('slow');
    expect(tierFor('PID:1C', { vizKind: 'state', category: 'Monitoreo OBD' })).toBe('slow');
    expect(tierFor('DID:2353@715', { vizKind: 'line', category: 'Seguridad' })).toBe('slow');
  });
  it('puts temperatures, voltages and fuel in medium', () => {
    expect(tierFor('PID:05', { vizKind: 'line', category: 'Motor' })).toBe('medium');
    expect(tierFor('PID:42', { vizKind: 'line', category: 'Eléctrico' })).toBe('medium');
    expect(tierFor('DID:2206@714', { vizKind: 'gauge', category: 'Combustible' })).toBe('medium');
  });
});

describe('planTierPeriods (RF3)', () => {
  const counts = { fast: 14, medium: 30, slow: 25 };

  it('gives fast its 2 Hz target and medium/slow their targets when the adapter is fast enough', () => {
    const p = planTierPeriods({ fast: 4, medium: 10, slow: 10 }, 20);
    expect(p).toEqual({ ...TIER_TARGET_MS, critical: CRITICAL_TARGET_MS });
  });

  it.each([3, 6, 10])('never spends more than 90 %% of %d req/s and keeps fast at >= 60 %% of the budget', (rps) => {
    const p = planTierPeriods(counts, rps);
    const demand = counts.fast / (p.fast / 1000) + counts.medium / (p.medium / 1000) + counts.slow / (p.slow / 1000);
    expect(demand).toBeLessThanOrEqual(rps * 0.9 + 1e-9);
    expect(counts.fast / (p.fast / 1000)).toBeGreaterThanOrEqual(rps * 0.9 * 0.6 - 1e-9);
    expect(p.fast).toBeGreaterThanOrEqual(TIER_TARGET_MS.fast);
    expect(p.medium).toBeGreaterThanOrEqual(TIER_TARGET_MS.medium);
    expect(p.slow).toBeGreaterThanOrEqual(TIER_TARGET_MS.slow);
  });

  it('stretches medium and slow by the same factor when they do not fit', () => {
    const p = planTierPeriods(counts, 3);
    expect(p.medium / TIER_TARGET_MS.medium).toBeCloseTo(p.slow / TIER_TARGET_MS.slow, 6);
  });

  it('handles an empty tier and a zero rate without NaN', () => {
    const p = planTierPeriods({ fast: 0, medium: 5, slow: 0 }, 0);
    for (const v of Object.values(p)) expect(Number.isFinite(v)).toBe(true);
  });
});

describe('TripScheduler (RF2)', () => {
  it('is fair inside a tier: every fast signal within ±1 read of the others', () => {
    const fast = ['PID:0C', 'PID:0D', 'PID:11', 'PID:0B', 'PID:04', 'PID:49'].map((r) => sig(r, 'fast'));
    const s = new TripScheduler([...fast, sig('PID:05', 'medium'), sig('PID:1F', 'slow')]);
    s.setPeriods({ fast: 1000, medium: 7500, slow: 60000 });
    const { counts } = simulate(s, 120_000, 100);
    const fastCounts = fast.map((f) => counts.get(f.ref) ?? 0);
    expect(Math.max(...fastCounts) - Math.min(...fastCounts)).toBeLessThanOrEqual(1);
    // 1 Hz target over 120 s with plenty of capacity
    expect(Math.min(...fastCounts)).toBeGreaterThanOrEqual(110);
  });

  it('respects tier periods: medium ~ every 7.5 s, slow ~ once a minute', () => {
    const s = new TripScheduler([sig('PID:0C', 'fast'), sig('PID:05', 'medium'), sig('PID:1F', 'slow')]);
    s.setPeriods(TIER_TARGET_MS);
    const { counts } = simulate(s, 600_000, 100);
    expect(counts.get('PID:05')).toBeGreaterThanOrEqual(75);
    expect(counts.get('PID:05')).toBeLessThanOrEqual(82);
    expect(counts.get('PID:1F')).toBeGreaterThanOrEqual(10);
    expect(counts.get('PID:1F')).toBeLessThanOrEqual(11);
  });

  it('degrades proportionally when demand exceeds capacity (no tier starves)', () => {
    const refs = [...Array.from({ length: 10 }, (_, i) => sig(`PID:${(0x60 + i).toString(16).toUpperCase()}`, 'fast')), sig('PID:05', 'medium'), sig('PID:1F', 'slow')];
    const s = new TripScheduler(refs);
    s.setPeriods(TIER_TARGET_MS); // 20 req/s asked, 5 req/s available
    const { counts } = simulate(s, 300_000, 200);
    expect(counts.get('PID:05')).toBeGreaterThan(0);
    expect(counts.get('PID:1F')).toBeGreaterThan(0);
  });

  it('batches a gateway unit: its due signals go together, one header switch per batch', () => {
    const units = ['DID:2203@714', 'DID:1014@714', 'DID:202F@714'].map((r) => sig(r, 'medium'));
    const s = new TripScheduler([sig('PID:0C', 'fast'), sig('PID:0D', 'fast'), ...units, sig('DID:2A0A@710', 'medium')]);
    s.setPeriods(TIER_TARGET_MS);
    const { batches } = simulate(s, 120_000, 100);
    for (const batch of batches) expect(new Set(batch.map(pollTarget)).size).toBe(1);
    const unitBatches = batches.filter((b) => pollTarget(b[0]) === '714');
    expect(unitBatches.length).toBeGreaterThan(5);
    for (const b of unitBatches) expect(b).toHaveLength(3);
  });

  it('chains gateway units: after a unit batch another nearly-due unit goes next, not the engine', () => {
    const s = new TripScheduler([sig('PID:0C', 'fast'), sig('DID:2203@714', 'medium'), sig('DID:2A0A@710', 'medium')]);
    s.setPeriods(TIER_TARGET_MS);
    const { batches } = simulate(s, 120_000, 100);
    const targets = batches.map((b) => pollTarget(b[0]));
    const unitVisits = targets.filter((t, i) => t !== '7DF' && (i === 0 || targets[i - 1] === '7DF')).length;
    const unitBatches = targets.filter((t) => t !== '7DF').length;
    expect(unitBatches).toBeGreaterThanOrEqual(2 * unitVisits - 1); // both units in one tour
  });

  it('skips a signal flagged unsupported and counts a widget read as the scheduler read', () => {
    const s = new TripScheduler([sig('PID:0C', 'fast'), sig('PID:0D', 'fast')]);
    s.setPeriods({ fast: 1000, medium: 7500, slow: 60000 });
    s.skip('PID:0D');
    expect(s.activeCount()).toBe(1);
    s.markRead('PID:0C', 0); // e.g. a pinned widget read it
    expect(s.next(10).batch).toEqual([]);
    expect(s.next(10).waitMs).toBe(990);
    expect(s.next(1000).batch).toEqual(['PID:0C']);
  });

  it('ignores reads of refs it does not know', () => {
    const s = new TripScheduler([sig('PID:0C', 'fast')]);
    expect(() => s.markRead('PID:99', 5)).not.toThrow();
    expect(s.has('PID:99')).toBe(false);
  });
});

describe('ThroughputMeter (RF3)', () => {
  it('reports reads per second of time spent reading, blended 50/50 per window', () => {
    const m = new ThroughputMeter();
    expect(m.rps()).toBeNull();
    for (let i = 0; i < 50; i++) m.record(100);
    expect(m.rps()).toBeCloseTo(10, 6); // open window
    m.closeWindow();
    for (let i = 0; i < 100; i++) m.record(200);
    expect(m.rps()).toBeCloseTo(10, 6); // the closed value until the next window closes
    m.closeWindow();
    expect(m.rps()).toBeCloseTo(7.5, 6);
    m.closeWindow(); // empty window: unchanged
    expect(m.rps()).toBeCloseTo(7.5, 6);
  });
});

describe('TripScheduler PID packing (SPEC 0070 RF5)', () => {
  const fast = ['PID:0C', 'PID:0D', 'PID:11', 'PID:0B', 'PID:04', 'PID:0E', 'PID:10', 'PID:06'].map((r) => sig(r, 'fast'));
  const periods = { fast: 1000, medium: 7500, slow: 60_000 };

  it('tops a PID batch up to the pack size with PIDs due within half their period', () => {
    const s = new TripScheduler(fast);
    s.setPeriods(periods);
    s.setPackSize(6);
    // stagger: PIDs read at t=0, 100, … 700 → due at 1000 … 1700
    fast.forEach((f, i) => s.markRead(f.ref, i * 100));
    const { batch } = s.next(1150); // 0C (1000) and 0D (1100) are due; the rest within 500 ms
    expect(batch).toEqual(['PID:0C', 'PID:0D', 'PID:11', 'PID:0B', 'PID:04', 'PID:0E']);
  });

  it('without packing (pack size 1) the batch keeps only the due ones', () => {
    const s = new TripScheduler(fast);
    s.setPeriods(periods);
    fast.forEach((f, i) => s.markRead(f.ref, i * 100));
    expect(s.next(1150).batch).toEqual(['PID:0C', 'PID:0D']);
  });

  it('never pulls a PID that is not nearly due, never mixes headers, caps at two packs', () => {
    const s = new TripScheduler([...fast, sig('DID:11BD', 'medium'), sig('PID:05', 'medium')]);
    s.setPeriods(periods);
    s.setPackSize(6);
    fast.forEach((f) => s.markRead(f.ref, 0));
    s.markRead('PID:05', 1000); // due at 8500: far away
    s.markRead('DID:11BD', 0);
    const { batch } = s.next(1000);
    expect(batch).toHaveLength(8); // all 8 fast PIDs are due; 05 is not nearly due
    expect(batch).not.toContain('PID:05');
    expect(batch.every((r) => r.startsWith('PID:'))).toBe(true);
    const many = new TripScheduler(Array.from({ length: 20 }, (_, i) => sig(`PID:${(0x40 + i).toString(16).toUpperCase()}`, 'fast')));
    many.setPackSize(6);
    expect(many.next(0).batch).toHaveLength(12);
  });

  it('packed batches read the fast tier at the planned rate with fewer requests (simulated 60 s, 120 ms per request)', () => {
    const run = (pack: number): { requests: number; reads: number } => {
      const s = new TripScheduler(fast);
      s.setPeriods({ fast: 500, medium: 7500, slow: 60_000 });
      s.setPackSize(pack);
      let now = 0;
      let requests = 0;
      let reads = 0;
      while (now < 60_000) {
        const { batch, waitMs } = s.next(now);
        if (batch.length === 0) {
          now += Math.max(1, waitMs);
          continue;
        }
        for (const ref of batch) s.markRead(ref, now);
        const n = Math.ceil(batch.length / pack);
        requests += n;
        reads += batch.length;
        now += 120 * n;
      }
      return { requests, reads };
    };
    const single = run(1);
    const packed = run(6);
    // 8 PIDs every 500 ms need 16 reads/s; singly 120 ms each caps at ~8.3/s, packed at ~6 × 8.3.
    expect(packed.reads).toBeGreaterThan(single.reads * 1.8);
    expect(packed.reads / packed.requests).toBeGreaterThan(3);
  });
});

describe('ThroughputMeter signals vs requests (SPEC 0070)', () => {
  it('counts signals per second apart from requests per second', () => {
    const m = new ThroughputMeter();
    m.record(200, 6, 1); // one packed request, 6 PIDs
    m.record(200, 1, 1);
    expect(m.rps()).toBeCloseTo(5, 6);
    expect(m.sps()).toBeCloseTo(17.5, 6);
    m.closeWindow();
    m.record(100, 1, 1);
    m.closeWindow();
    expect(m.rps()).toBeCloseTo((5 + 10) / 2, 6);
    expect(m.sps()).toBeCloseTo((17.5 + 10) / 2, 6);
  });
});


describe('SPEC 0071 maxLag', () => {
  it('worst lateness of a tier in periods; never-read and skipped signals ignored', () => {
    const s = new TripScheduler([
      { ref: 'PID:0C', tier: 'fast' },
      { ref: 'PID:0D', tier: 'fast' },
      { ref: 'PID:05', tier: 'medium' }
    ]);
    s.setPeriods({ fast: 1000, medium: 7500, slow: 60_000 });
    expect(s.maxLag(5000)).toBe(0); // nothing read yet
    s.markRead('PID:0C', 0); // due 1000
    s.markRead('PID:0D', 2000); // due 3000
    s.markRead('PID:05', 0); // due 7500
    expect(s.maxLag(2500)).toBe(1.5);
    expect(s.maxLag(500)).toBe(0);
    s.skip('PID:0C');
    expect(s.maxLag(4000)).toBe(1);
    expect(s.maxLag(30_000, 'medium')).toBe(3);
  });
});

describe('SPEC 0082 start-up and critical signals', () => {
  const hex = (n: number): string => n.toString(16).toUpperCase().padStart(4, '0');
  /** Same shape as ddc-trip-11: 2 critical, 13 fast, 39 medium, 455 slow (60 of them on unit headers). */
  function tripLikeSignals(): SchedulerSignal[] {
    const fast = ['PID:04', 'PID:06', 'PID:07', 'PID:0B', 'PID:0C', 'PID:0E', 'PID:10', 'PID:11', 'PID:24', 'PID:44', 'PID:45', 'PID:47', 'PID:49'];
    const medium = [
      ...Array.from({ length: 30 }, (_, i) => `DID:${hex(0x1100 + i)}`),
      ...Array.from({ length: 9 }, (_, i) => `DID:${hex(0x2200 + i)}@714`)
    ];
    const slow = [
      ...Array.from({ length: 395 }, (_, i) => `DID:${hex(0x1200 + i)}`),
      ...Array.from({ length: 30 }, (_, i) => `DID:${hex(0x0400 + i)}@714`),
      ...Array.from({ length: 30 }, (_, i) => `DID:${hex(0x0400 + i)}@710`)
    ];
    return [
      sig('PID:0D', 'fast'),
      sig('DID:113F', 'fast'),
      ...fast.map((r) => sig(r, 'fast')),
      ...medium.map((r) => sig(r, 'medium')),
      ...slow.map((r) => sig(r, 'slow'))
    ];
  }

  /** Reads one signal per 1000/sps ms, re-plans every 10 s; returns the read times (relative) per ref. */
  function run(startAt: number, sps: number, durationMs: number): Map<string, number[]> {
    const s = new TripScheduler(tripLikeSignals(), { startAt, critical: ['PID:0D', 'DID:113F'] });
    s.setPeriods(planTierPeriods(s.tierCounts(), sps));
    const reads = new Map<string, number[]>();
    const perRead = Math.round(1000 / sps);
    let now = startAt;
    let lastPlan = startAt;
    while (now - startAt < durationMs) {
      if (now - lastPlan >= 10_000) {
        lastPlan = now;
        s.setPeriods(planTierPeriods(s.tierCounts(), sps));
      }
      const { batch, waitMs } = s.next(now);
      if (batch.length === 0) {
        now += Math.max(1, waitMs);
        continue;
      }
      for (const ref of batch) {
        s.markRead(ref, now);
        const list = reads.get(ref) ?? [];
        list.push(now - startAt);
        reads.set(ref, list);
        now += perRead;
      }
    }
    return reads;
  }

  const maxGap = (times: readonly number[] | undefined, untilMs: number): number => {
    const t = [0, ...(times ?? []), untilMs];
    let worst = 0;
    for (let i = 1; i < t.length; i++) worst = Math.max(worst, t[i] - t[i - 1]);
    return worst;
  };

  it.each([1.3, 2.0])('AC1: at %d signals/s speed and fuel rate never wait more than 10 s, from the first second', (sps) => {
    const reads = run(1_797_760_651_000, sps, 600_000);
    expect(maxGap(reads.get('PID:0D'), 600_000)).toBeLessThanOrEqual(10_000);
    expect(maxGap(reads.get('DID:113F'), 600_000)).toBeLessThanOrEqual(10_000);
    expect(reads.get('PID:0D')?.[0]).toBeLessThan(2000);
  });

  it('AC1: every slow signal is read within two slow periods (1.3 signals/s)', () => {
    const counts = new TripScheduler(tripLikeSignals(), { critical: ['PID:0D', 'DID:113F'] }).tierCounts();
    const slowPeriod = planTierPeriods(counts, 1.3).slow;
    const reads = run(1_797_760_651_000, 1.3, 2 * slowPeriod);
    const slow = tripLikeSignals().filter((x) => x.tier === 'slow');
    for (const x of slow) expect(reads.get(x.ref)?.length ?? 0).toBeGreaterThan(0);
  });

  it('AC2: the read pattern does not depend on the clock origin', () => {
    const a = run(1_797_760_651_000, 1.3, 300_000);
    const b = run(0, 1.3, 300_000);
    expect([...a.entries()].sort()).toEqual([...b.entries()].sort());
  });

  it('staggers the first read of medium and slow over one period of their tier', () => {
    const s = new TripScheduler([sig('PID:0C', 'fast'), sig('PID:05', 'medium'), sig('PID:2F', 'medium'), sig('PID:1F', 'slow'), sig('PID:1C', 'slow')], {
      startAt: 5000
    });
    expect(s.next(5000).batch).toEqual(['PID:0C', 'PID:05', 'PID:1F']); // the first of each tier is due at the start
    s.markRead('PID:0C', 5000);
    s.markRead('PID:05', 5000);
    s.markRead('PID:1F', 5000);
    expect(s.next(5000 + 3749).batch).not.toContain('PID:2F');
    expect(s.next(5000 + 3750).batch).toContain('PID:2F'); // half the medium target
    expect(s.next(5000 + 30_000).batch).toContain('PID:1C'); // half the slow target
  });

  it('plans a reserved share for critical signals, out of the fast budget', () => {
    const p = planTierPeriods({ fast: 15, medium: 39, slow: 455, critical: 2 }, 1.3);
    expect(p.critical).toBeCloseTo(2000 / (0.5 * 1.3 * 0.9), 6); // 2 signals in half the budget
    const restBudget = 1.3 * 0.9 * 0.5;
    expect(13 / (p.fast / 1000)).toBeCloseTo(0.6 * restBudget, 6); // fast keeps its 60 % of what is left
    const fastAdapter = planTierPeriods({ fast: 4, medium: 0, slow: 0, critical: 2 }, 20);
    expect(fastAdapter.critical).toBe(CRITICAL_TARGET_MS);
    expect(planTierPeriods({ fast: 4, medium: 0, slow: 0 }, 20).critical).toBe(CRITICAL_TARGET_MS);
  });

  it('a due critical signal beats never-read signals and unit chaining', () => {
    const s = new TripScheduler([sig('PID:0D', 'fast'), sig('DID:2203@714', 'medium'), sig('DID:2A0A@710', 'medium')], {
      startAt: 0,
      critical: ['PID:0D']
    });
    s.setPeriods({ fast: 1000, medium: 7500, slow: 60_000, critical: 2000 });
    expect(s.next(0).batch).toEqual(['PID:0D']);
    s.markRead('PID:0D', 0);
    expect(s.next(1).batch).toEqual(['DID:2203@714']); // nothing critical due: the unit goes
    s.markRead('DID:2203@714', 1);
    expect(s.next(2000).batch).toEqual(['PID:0D']); // 710 is nearly due, but 0D is due now
  });

  it('maxLag measures a critical signal against its own period and still ignores never-read ones', () => {
    const s = new TripScheduler([sig('PID:0D', 'fast'), sig('PID:0C', 'fast')], { startAt: 0, critical: ['PID:0D'] });
    s.setPeriods({ fast: 10_000, medium: 7500, slow: 60_000, critical: 2000 });
    expect(s.maxLag(50_000)).toBe(0);
    s.markRead('PID:0D', 0); // due 2000
    expect(s.maxLag(6000)).toBe(2);
    expect(s.criticalPeriod()).toBe(2000);
  });
});
