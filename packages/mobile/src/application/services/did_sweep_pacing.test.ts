import {
  burstBudgetMs,
  burstSize,
  IDLE_CONTEXT,
  isStarving,
  pauseAfterBurst,
  SweepPacer,
  type BusContext,
  type PacerPorts
} from '@/application/services/did_sweep_pacing';
import { SWEEP_PACING } from '@/config/did_sweep_ranges';

/** SPEC 0071 AC1 — bus sharing of the background sweep. */
const trip = (fastPeriodMs: number, fastLag = 0): BusContext => ({ use: 'trip', fastPeriodMs, fastLag });
const live: BusContext = { use: 'live', fastPeriodMs: null, fastLag: 0 };

describe('burst size and pause', () => {
  const lat = (steadyMs: number | null, switchMs = 0) => ({ steadyMs, switchMs });

  it('budget: 1.5 s idle, 500 ms with another poller, 3/4 of the fast period (capped) under a trip', () => {
    expect(burstBudgetMs(IDLE_CONTEXT, SWEEP_PACING)).toBe(SWEEP_PACING.burstMaxMs);
    expect(burstBudgetMs(live, SWEEP_PACING)).toBe(SWEEP_PACING.liveBurstMaxMs);
    expect(burstBudgetMs(trip(900), SWEEP_PACING)).toBe(900 * SWEEP_PACING.tripPeriodShare);
    expect(burstBudgetMs(trip(10_000), SWEEP_PACING)).toBe(SWEEP_PACING.burstMaxMs);
  });

  it('size: (budget − switch) / steady latency, 1..16; unknown latency = 2', () => {
    expect(burstSize(lat(null), IDLE_CONTEXT, SWEEP_PACING)).toBe(2);
    expect(burstSize(lat(120), IDLE_CONTEXT, SWEEP_PACING)).toBe(Math.floor(SWEEP_PACING.burstMaxMs / 120));
    expect(burstSize(lat(120, 500), IDLE_CONTEXT, SWEEP_PACING)).toBe(Math.floor((SWEEP_PACING.burstMaxMs - 500) / 120));
    expect(burstSize(lat(120), live, SWEEP_PACING)).toBe(Math.floor(SWEEP_PACING.liveBurstMaxMs / 120));
    expect(burstSize(lat(120), trip(900), SWEEP_PACING)).toBe(Math.floor((900 * SWEEP_PACING.tripPeriodShare) / 120));
    expect(burstSize(lat(2000), trip(900), SWEEP_PACING)).toBe(1);
    expect(burstSize(lat(120, 5000), trip(900), SWEEP_PACING)).toBe(1);
    expect(burstSize(lat(10), IDLE_CONTEXT, SWEEP_PACING)).toBe(SWEEP_PACING.maxBurst);
  });

  it('pause: the fixed gap without a trip; under a trip (busy + switch back) × (1 − 0.2) / 0.2', () => {
    const k = (1 - SWEEP_PACING.tripShare) / SWEEP_PACING.tripShare;
    expect(pauseAfterBurst(800, IDLE_CONTEXT, SWEEP_PACING, 400)).toBe(SWEEP_PACING.gapMs);
    expect(pauseAfterBurst(800, live, SWEEP_PACING)).toBe(SWEEP_PACING.gapMs);
    expect(pauseAfterBurst(800, trip(3000), SWEEP_PACING)).toBe(Math.ceil(800 * k));
    expect(pauseAfterBurst(800, trip(3000), SWEEP_PACING, 400)).toBe(Math.ceil(1200 * k));
    expect(pauseAfterBurst(0, trip(3000), SWEEP_PACING)).toBe(SWEEP_PACING.gapMs);
  });

  it('starving only under a trip with a fast signal a whole period late', () => {
    expect(isStarving(trip(3000, 0.99))).toBe(false);
    expect(isStarving(trip(3000, 1))).toBe(true);
    expect(isStarving({ ...live, fastLag: 5 })).toBe(false);
  });
});

/** Virtual bus: the sweep's exchanges cost `latency` ms; the trip "reads" while the sweep sleeps. */
function virtualBus(contexts: () => BusContext, latency = 120, switchMs = 0) {
  let clock = 0;
  let first = false;
  const log: string[] = [];
  const ports: PacerPorts = {
    context: contexts,
    acquire: async () => {
      log.push('acquire');
      first = true;
    },
    release: () => void log.push('release'),
    sleep: async (ms) => {
      log.push(`sleep ${ms}`);
      clock += ms;
    },
    now: () => clock
  };
  const exchange = async (): Promise<void> => {
    clock += latency + (first ? switchMs : 0);
    first = false;
  };
  return { ports, log, exchange, clock: () => clock };
}

describe('SweepPacer', () => {
  it('first burst is two DIDs (the second measures the steady latency), then bursts sized from it', async () => {
    const bus = virtualBus(() => IDLE_CONTEXT, 120, 300);
    const pacer = new SweepPacer(bus.ports, SWEEP_PACING);
    for (let i = 0; i < 20; i++) {
      await pacer.request(bus.exchange);
      await pacer.afterProbe();
    }
    pacer.release(); // the last burst is still held until the runner releases it
    expect(bus.log.slice(0, 3)).toEqual(['acquire', 'release', `sleep ${SWEEP_PACING.gapMs}`]);
    expect(pacer.latency()).toEqual({ steadyMs: 120, switchMs: 300 });
    const size = Math.floor((SWEEP_PACING.burstMaxMs - 300) / 120);
    const acquires = bus.log.filter((l) => l === 'acquire').length;
    expect(acquires).toBe(1 + Math.ceil(18 / size));
    expect(pacer.stats()).toMatchObject({ requests: 20, bursts: acquires, busyMs: 20 * 120 + acquires * 300 });
  });

  it('under a trip the sweep holds at most 20 % of the bus time, header switches charged to it', async () => {
    for (const switchMs of [0, 500]) {
      const bus = virtualBus(() => trip(3000), 120, switchMs);
      const pacer = new SweepPacer(bus.ports, SWEEP_PACING);
      for (let i = 0; i < 500; i++) {
        await pacer.request(bus.exchange);
        await pacer.afterProbe();
      }
      pacer.release();
      await pacer.afterProbe(); // the pause owed by the last burst
      const { busyMs, bursts } = pacer.stats();
      const share = (busyMs + bursts * switchMs) / bus.clock(); // the trip pays one switch back per burst
      expect(share).toBeLessThanOrEqual(SWEEP_PACING.tripShare + 0.015); // ceil() of each pause and the gap floor
      expect(share).toBeGreaterThan(SWEEP_PACING.tripShare * 0.85);
    }
  });

  it('starvation guard: waits while a fast trip signal is a period late, then goes on', async () => {
    let lag = 1.5;
    const bus = virtualBus(() => trip(3000, lag));
    const sleep = bus.ports.sleep;
    let guards = 0;
    bus.ports.sleep = async (ms, signal) => {
      if (ms === SWEEP_PACING.guardPauseMs && ++guards === 3) lag = 0;
      return sleep(ms, signal);
    };
    const pacer = new SweepPacer(bus.ports, SWEEP_PACING);
    for (let i = 0; i < 2; i++) {
      await pacer.request(bus.exchange); // the first burst is two DIDs
      await pacer.afterProbe();
    }
    expect(guards).toBe(3);
    expect(pacer.isHeld()).toBe(false);
  });

  it('guard ends at once on abort; release is idempotent', async () => {
    const bus = virtualBus(() => trip(3000, 9));
    const pacer = new SweepPacer(bus.ports, SWEEP_PACING);
    const c = new AbortController();
    c.abort();
    await pacer.request(bus.exchange);
    await pacer.afterProbe(c.signal);
    pacer.release();
    expect(bus.log.filter((l) => l === 'release')).toHaveLength(1);
  });

  it('a failed exchange still counts and keeps the lease until released', async () => {
    const bus = virtualBus(() => IDLE_CONTEXT);
    const pacer = new SweepPacer(bus.ports, SWEEP_PACING);
    await expect(pacer.request(async () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect(pacer.isHeld()).toBe(true);
    pacer.release();
    expect(pacer.isHeld()).toBe(false);
  });
});

describe('SPEC 0083 study trip', () => {
  it('a running sweep finishes its burst and sends nothing until the study trip ends', async () => {
    let clock = 0;
    let use: BusContext['use'] = 'study';
    const slept: number[] = [];
    let requests = 0;
    const pacer = new SweepPacer(
      {
        context: () => ({ use, fastPeriodMs: null, fastLag: 0 }),
        acquire: async () => undefined,
        release: () => undefined,
        now: () => clock,
        sleep: async (ms) => {
          slept.push(ms);
          clock += ms;
          if (clock > 60_000) use = 'idle';
        }
      },
      SWEEP_PACING
    );
    const probe = async (): Promise<void> => {
      await pacer.request(async () => {
        requests++;
        clock += 100;
      });
      await pacer.afterProbe();
    };
    await probe();
    expect(requests).toBe(1);
    expect(clock).toBeGreaterThan(60_000);
    expect(pacer.isHeld()).toBe(false);
  });
});
