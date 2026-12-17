import {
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
    expect(p).toEqual(TIER_TARGET_MS);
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
