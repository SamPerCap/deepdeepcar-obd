jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logDecision: jest.fn(), logZodError: jest.fn() }));
import { VOLTAGE_PROFILES } from '@/core/constants/voltage_profiles';
import {
  BATTERY_TIMING,
  evaluateBatteryTest,
  evaluateCrank,
  hasBatteryResult,
  runBatteryTest,
  type BatteryMeasurements,
  type BatteryPhase,
  type BatteryRequester,
  type BatteryTestDeps,
  type BatteryTestOptions
} from './battery_test_service';

const SMART: BatteryTestOptions = { batteryType: 'unknown', rested: true, profile: VOLTAGE_PROFILES.smart_alternator };
const CONVENTIONAL: BatteryTestOptions = { ...SMART, profile: VOLTAGE_PROFILES.conventional };

const restAt = (v: number, ecuV: number | null = v, rpm: number | null = 0) => Array.from({ length: 5 }, (_, i) => ({ t: i * 1000, v, rpm, ecuV }));
const engine = (v: number, rpm: number | null = 800) => Array.from({ length: 5 }, (_, i) => ({ t: i * 1000, v, rpm }));
/** Readings every `step` ms. */
const crankOf = (vs: (number | null)[], step = 100) => vs.map((v, i) => ({ t: i * step, v }));
const GOOD_CRANK = crankOf([12.6, 12.5, 10.8, 10.6, 11, 12.2, 13.9]);
const measured = (over: Partial<BatteryMeasurements> = {}): BatteryMeasurements => ({ end: 'completed', source: 'adapter', rest: restAt(12.6), crank: GOOD_CRANK, idle: engine(14.2), load: engine(13.9), ...over });
const traffic = (m: BatteryMeasurements, o = SMART) => Object.fromEntries(evaluateBatteryTest(m, o).checks.map((c) => [c.id, c.traffic]));

describe('cranking (SPEC 0087 AC6)', () => {
  it('is good only when the whole dip was read closely', () => {
    expect(evaluateCrank(GOOD_CRANK, 12.6)).toMatchObject({ traffic: 'green', measured: 10.6 });
  });

  it.each([
    ['no dip at all', crankOf([12.6, 12.5, 13.9])],
    ['no readings', []],
    ['only the edge of the start', crankOf([12.6, 11.8, 13.9])],
    ['slow readings', crankOf([12.6, 10.8, 10.6, 11, 13.9], 400)],
    ['a failed read inside the dip', crankOf([12.6, 10.8, null, 10.6, 11, 13.9])],
    ['a failed read at the edge', crankOf([12.6, null, 10.8, 10.6, 11, 13.9])],
    ['too few readings in the dip', crankOf([12.6, 10.8, 10.6, 13.9])],
    ['readings that start inside the dip', crankOf([10.8, 10.6, 11, 13.9])],
    ['readings that stop inside the dip', crankOf([12.6, 10.8, 10.6, 11])]
  ])('is not measured with %s', (_, samples) => {
    expect(evaluateCrank(samples, 12.6).traffic).toBe('grey');
  });

  it('reports a low reading however poor the sampling', () => {
    expect(evaluateCrank(crankOf([12.6, 9.4, 13.9], 700), 12.6).traffic).toBe('amber');
    expect(evaluateCrank(crankOf([12.6, null, 7.9, null], 700), 12.6).traffic).toBe('red');
  });

  it('is not measured without a rest voltage', () => {
    expect(evaluateCrank(GOOD_CRANK, null).traffic).toBe('grey');
  });
});

describe('rest (AC8)', () => {
  it('follows the profile', () => {
    expect(traffic(measured()).rest).toBe('green');
    expect(traffic(measured({ rest: restAt(12.2) })).rest).toBe('amber');
    expect(traffic(measured({ rest: restAt(11.8) })).rest).toBe('red');
  });

  it('asks a little more of an AGM battery', () => {
    expect(traffic(measured({ rest: restAt(12.45) })).rest).toBe('green');
    expect(traffic(measured({ rest: restAt(12.45) }), { ...SMART, batteryType: 'agm' }).rest).toBe('amber');
  });

  it('is never good on a recently stopped engine or with surface charge; low still counts', () => {
    const recent = { ...SMART, rested: false };
    expect(traffic(measured(), recent).rest).toBe('grey');
    expect(traffic(measured({ rest: restAt(12.1) }), recent).rest).toBe('amber');
    expect(traffic(measured({ rest: restAt(13.1) })).rest).toBe('grey');
  });

  it('needs the engine confirmed stopped', () => {
    expect(traffic(measured({ rest: restAt(12.6, 12.6, null) })).rest).toBe('grey');
  });

  it('nothing is good when adapter and ECU disagree; a problem still shows', () => {
    const { checks, verdict } = evaluateBatteryTest(measured({ rest: restAt(12.6, 11.9), load: engine(15.8) }), SMART);
    expect(checks.map((c) => c.traffic)).toEqual(['grey', 'grey', 'grey', 'red']);
    expect(verdict).toBe('red');
    expect(checks[0].message).toMatch(/difieren en 0,7 V/);
  });
});

describe('charging (AC7)', () => {
  it('smart alternator: a low voltage alone is inconclusive, never an alarm', () => {
    const t = traffic(measured({ idle: engine(12.5), load: engine(12.4) }));
    expect([t.idle, t.load]).toEqual(['grey', 'grey']);
  });

  it('smart alternator: charge seen in one step explains the other', () => {
    const t = traffic(measured({ idle: engine(12.5), load: engine(14) }));
    expect([t.idle, t.load]).toEqual(['green', 'green']);
  });

  it('smart alternator: flags a battery that feeds the consumers alone', () => {
    expect(traffic(measured({ idle: engine(12.3), load: engine(11.6) })).load).toBe('amber');
    // under the profile minimum but no lower than at rest: a flat battery, already reported by the rest step
    expect(traffic(measured({ rest: restAt(11.7), idle: engine(11.7), load: engine(11.7) })).load).toBe('grey');
  });

  it('an EFB battery means smart charging even with the conventional profile', () => {
    const low = measured({ idle: engine(12.5), load: engine(12.5) });
    expect(traffic(low, CONVENTIONAL).idle).toBe('red');
    expect(traffic(low, { ...CONVENTIONAL, batteryType: 'efb' }).idle).toBe('grey');
  });

  it('conventional alternator: green, amber and red', () => {
    const at = (idle: number, load: number) => { const t = traffic(measured({ idle: engine(idle), load: engine(load) }), CONVENTIONAL); return [t.idle, t.load]; };
    expect(at(14.1, 13.2)).toEqual(['green', 'green']);
    expect(at(13.2, 12.7)).toEqual(['amber', 'amber']);
    expect(at(12.8, 12.2)).toEqual(['red', 'red']);
  });

  it('overcharge is flagged on both', () => {
    expect(traffic(measured({ idle: engine(15.8) })).idle).toBe('red');
    expect(traffic(measured({ idle: engine(15.2) })).idle).toBe('amber');
    expect(traffic(measured({ idle: engine(15.2) }), CONVENTIONAL).idle).toBe('red');
  });

  it('readings with the engine stopped by start-stop do not count', () => {
    const r = evaluateBatteryTest(measured({ idle: engine(12.4, 0) }), SMART).checks.find((c) => c.id === 'idle');
    expect(r).toMatchObject({ traffic: 'grey', measured: null });
  });

  it('one step without data keeps the verdict from being good', () => {
    expect(evaluateBatteryTest(measured(), SMART).verdict).toBe('green');
    expect(evaluateBatteryTest(measured({ crank: [] }), SMART).verdict).toBe('grey');
  });
});

/** Simulated car on a virtual clock: started `startAfterMs` after being asked, cranking for 800 ms. */
function car(over: { readMs?: number; startAfterMs?: number | null; ecuDownWhileCranking?: boolean; atrv?: boolean; running?: boolean; resetOnCrank?: boolean } = {}) {
  const { readMs = 100, startAfterMs = 6000, ecuDownWhileCranking = true, atrv = true, running = false, resetOnCrank = false } = over;
  let now = 0;
  let crankAt = Infinity;
  let concurrent = 0;
  let maxQueued = 0;
  let chain: Promise<unknown> = Promise.resolve();
  const phases: BatteryPhase[] = [];
  const state = () => (running || now >= crankAt + 800 ? 'on' : now >= crankAt ? 'cranking' : 'off');
  const volts = () => ({ off: 12.6, cranking: 10.4, on: 14.2 })[state()];
  const ecuDown = () => state() === 'cranking' && ecuDownWhileCranking;
  const requester: BatteryRequester = {
    sendAll: async (r: Buffer) => {
      if (ecuDown()) throw new Error('ELM327: NO DATA');
      const n = r[1] === 0x0c ? (state() === 'on' ? 800 * 4 : 0) : Math.round(volts() * 1000);
      return [Buffer.from([0x41, r[1], n >> 8, n & 0xff])];
    },
    readSupplyVoltage: async () => {
      if (!atrv) throw new Error('ELM327: AT RV failed (?).');
      if (resetOnCrank && state() !== 'off') throw new Error('ELM327: AT RV failed (LV RESET).');
      return volts();
    }
  };
  const deps: BatteryTestDeps = {
    withTransport: (fn) => {
      maxQueued = Math.max(maxQueued, ++concurrent);
      const run = chain.then(async () => {
        now += readMs;
        return fn(requester);
      });
      chain = run.catch(() => undefined);
      return run.finally(() => { concurrent--; });
    },
    sleep: async (ms) => { now += ms; },
    now: () => now,
    stopReason: () => null,
    onProgress: (phase) => {
      if (phases[phases.length - 1] !== phase) phases.push(phase);
      if (phase === 'crank' && startAfterMs !== null) crankAt = now + startAfterMs;
    }
  };
  return { deps, phases, pending: () => concurrent, maxQueued: () => maxQueued, elapsed: () => now, stopAt: (phase: BatteryPhase, why: 'cancelled' | 'link_lost') => {
    const base = deps.stopReason;
    (deps as { stopReason: BatteryTestDeps['stopReason'] }).stopReason = () => (phases.includes(phase) ? why : base());
  } };
}

describe('sequence against a simulated car (AC9)', () => {
  it('walks the four steps and measures a start the ECU does not answer through', async () => {
    const c = car();
    const m = await runBatteryTest(c.deps);
    expect(m).toMatchObject({ end: 'completed', source: 'adapter' });
    expect(c.phases).toEqual(['rest', 'crank', 'idle', 'load']);
    expect(evaluateBatteryTest(m, SMART).checks.map((x) => x.traffic)).toEqual(['green', 'green', 'green', 'green']);
    expect(c.maxQueued()).toBe(2); // one read always waiting behind the current one, never more
    expect(c.pending()).toBe(0);
    expect(c.elapsed()).toBeLessThan(90_000);
  });

  it('a slow link never calls the start good', async () => {
    for (const startAfterMs of [5000, 5300, 5650]) {
      const m = await runBatteryTest(car({ readMs: 700, startAfterMs }).deps);
      expect(m.end).toBe('completed');
      expect(evaluateBatteryTest(m, SMART).checks[1].traffic).toBe('grey');
    }
  });

  it('falls back to PID 42 for the whole test; the start is then not measured', async () => {
    const m = await runBatteryTest(car({ atrv: false }).deps);
    expect(m).toMatchObject({ end: 'completed', source: 'ecu' });
    expect(m.rest.every((s) => s.ecuV === null && s.v !== null)).toBe(true);
    expect(evaluateBatteryTest(m, SMART).checks.map((x) => x.traffic)).toEqual(['green', 'grey', 'green', 'green']);
  });

  it('stops when the engine is already running', async () => {
    const m = await runBatteryTest(car({ running: true }).deps);
    expect(m.end).toBe('engine_running');
    expect(hasBatteryResult(m)).toBe(false);
  });

  it('gives up when nobody starts the engine, keeping the rest value', async () => {
    const c = car({ startAfterMs: null });
    const m = await runBatteryTest(c.deps);
    expect(m.end).toBe('not_started');
    expect(c.elapsed()).toBeLessThan(BATTERY_TIMING.crankTimeoutMs + 20_000);
    expect(hasBatteryResult(m)).toBe(true);
    expect(evaluateBatteryTest(m, SMART).checks.map((x) => x.traffic)).toEqual(['green', 'grey', 'grey', 'grey']);
  });

  it('ends on an adapter reset and says so', async () => {
    const c = car({ resetOnCrank: true });
    const m = await runBatteryTest(c.deps);
    expect(m.end).toBe('adapter_reset');
    expect(c.pending()).toBe(0);
  });

  it.each(['cancelled', 'link_lost'] as const)('%s while waiting for the start leaves nothing queued', async (why) => {
    const c = car({ startAfterMs: null });
    c.stopAt('crank', why);
    const m = await runBatteryTest(c.deps);
    expect(m.end).toBe(why);
    expect(c.pending()).toBe(0);
    expect(hasBatteryResult(m)).toBe(why === 'link_lost');
  });

  it('without any voltage it ends at once', async () => {
    const c = car({ atrv: false });
    const deps: BatteryTestDeps = { ...c.deps, withTransport: async () => { throw new Error('NO DATA'); } };
    expect((await runBatteryTest(deps)).end).toBe('no_voltage');
  });
});
