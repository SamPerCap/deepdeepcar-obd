/** SPEC 0049 — guided health check. Oracles computed from HEALTH_THRESHOLDS and from the data itself. */
const mockLogDecision = jest.fn();
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn(),
  logZodError: jest.fn(),
  logDecision: (...a: unknown[]) => mockLogDecision(...a)
}));

import fc from 'fast-check';
import { collectHealthSamples, evaluateHealth, readHealthSample, HEALTH_THRESHOLDS as T, type HealthSample } from './health_check_service';
import type { ObdRequester } from './dtc_service';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';

const sample = (p: Partial<HealthSample>): HealthSample => ({ tMs: 0, rpm: null, voltage: null, coolantC: null, stft: null, ltft: null, runTimeS: null, ...p });
const many = (n: number, p: Partial<HealthSample>): HealthSample[] => Array.from({ length: n }, (_, i) => sample({ tMs: i * 1000, ...p }));
const traffic = (samples: HealthSample[], id: string): string | undefined => evaluateHealth(samples).checks.find((c) => c.id === id)?.traffic;
const eps = 0.01;

describe('resting battery', () => {
  it.each([
    [T.restVoltGreen, 'green'],
    [T.restVoltGreen - eps, 'amber'],
    [T.restVoltAmber, 'amber'],
    [T.restVoltAmber - eps, 'red']
  ])('%s V → %s', (v, expected) => {
    expect(traffic(many(T.minSamples, { rpm: 0, voltage: v }), 'batteryRest')).toBe(expected);
  });

  it('uses the median: an isolated spike does not change the verdict', () => {
    const s = [...many(4, { rpm: 0, voltage: 12.6 }), sample({ rpm: 0, voltage: 9 })];
    expect(traffic(s, 'batteryRest')).toBe('green');
  });

  it('fewer than minSamples with the engine stopped → grey', () => {
    expect(traffic(many(T.minSamples - 1, { rpm: 0, voltage: 12.6 }), 'batteryRest')).toBe('grey');
  });
});

describe('alternator charging', () => {
  it.each([
    [T.chargeVoltMin, 'green'],
    [T.chargeVoltMax, 'green'],
    [T.chargeVoltMin - eps, 'amber'],
    [T.chargeVoltMax + eps, 'amber'],
    [T.chargeVoltAmberMin - eps, 'red'],
    [T.chargeVoltAmberMax + eps, 'red']
  ])('%s V → %s', (v, expected) => {
    expect(traffic(many(T.minSamples, { rpm: 800, voltage: v }), 'charging')).toBe(expected);
  });
});

describe('thermostat', () => {
  it('reaches temperature → green even with little run time', () => {
    expect(traffic(many(3, { coolantC: T.thermostatGreenC, runTimeS: 60 }), 'thermostat')).toBe('green');
  });
  it('cold with little time → grey; cold after the time → amber/red', () => {
    expect(traffic(many(3, { coolantC: 60, runTimeS: T.thermostatWarmS - 1 }), 'thermostat')).toBe('grey');
    expect(traffic(many(3, { coolantC: T.thermostatAmberC, runTimeS: T.thermostatWarmS }), 'thermostat')).toBe('amber');
    expect(traffic(many(3, { coolantC: T.thermostatAmberC - 1, runTimeS: T.thermostatWarmS }), 'thermostat')).toBe('red');
  });
  it('overheating → red', () => {
    expect(traffic(many(3, { coolantC: T.overheatC }), 'thermostat')).toBe('red');
  });
});

describe('fuel trims', () => {
  it('property: the traffic light depends only on |mean(stft+ltft)| against the thresholds', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: -30, max: 30 }), fc.integer({ min: -30, max: 30 })), { minLength: T.minSamples, maxLength: 20 }), (pairs) => {
        const s = pairs.map(([st, lt]) => sample({ rpm: 800, coolantC: 90, stft: st, ltft: lt }));
        const m = Math.round((pairs.reduce((a, [st, lt]) => a + st + lt, 0) / pairs.length) * 10) / 10;
        const expected = Math.abs(m) <= T.trimGreenPct ? 'green' : Math.abs(m) <= T.trimAmberPct ? 'amber' : 'red';
        expect(traffic(s, 'fuelTrim')).toBe(expected);
      })
    );
  });
  it('cold engine does not count', () => {
    expect(traffic(many(5, { rpm: 800, coolantC: T.trimWarmC - 1, stft: 25, ltft: 10 }), 'fuelTrim')).toBe('grey');
  });
});

describe('evaluateHealth', () => {
  it('records 4 decisions and the verdict is the worst one', () => {
    mockLogDecision.mockClear();
    const s = [...many(3, { rpm: 0, voltage: 11.5 }), ...many(3, { rpm: 800, voltage: 14, coolantC: 90, stft: 1, ltft: 2 })];
    const r = evaluateHealth(s);
    expect(r.verdict).toBe('red');
    expect(mockLogDecision).toHaveBeenCalledTimes(4);
  });
  it('UI step 5b: correct checks + one without data → verdict unavailable, never correct', () => {
    const r = evaluateHealth(many(3, { rpm: 0, voltage: 12.7 }));
    expect(r.checks.find((c) => c.id === 'batteryRest')?.traffic).toBe('green');
    expect(r.checks.filter((c) => c.traffic === 'grey').length).toBeGreaterThan(0);
    expect(r.verdict).toBe('grey');
  });
  it('UI step 5b: no sample at all → unavailable', () => {
    expect(evaluateHealth([]).verdict).toBe('grey');
  });
});

describe('sampling', () => {
  function requester(): ObdRequester & { sent: string[] } {
    const sent: string[] = [];
    return {
      sent,
      async sendAll(req) {
        const pid = req[1];
        sent.push(req.toString('hex'));
        const data: Record<number, number[]> = { 0x0c: [0x0c, 0x80], 0x42: [0x37, 0x6e], 0x05: [130], 0x06: [128], 0x07: [138] };
        if (!data[pid]) throw new Elm327Error('ELM327: NO DATA (no response from ECU)');
        return [Buffer.from([0x41, pid, ...data[pid]])];
      }
    };
  }

  it('decodes a sample with the J1979 formulas', async () => {
    const s = await readHealthSample(requester(), 0);
    expect(s).toEqual({ tMs: 0, rpm: (0x0c * 256 + 0x80) / 4, voltage: (0x37 * 256 + 0x6e) / 1000, coolantC: 130 - 40, stft: 0, ltft: ((138 - 128) * 100) / 128, runTimeS: null });
  });

  it('one mutex per sample, stops asking for NO DATA PIDs and stops on cancel', async () => {
    const r = requester();
    let calls = 0;
    let cancelled = false;
    const samples = await collectHealthSamples(5, 1000, {
      withTransport: async (fn) => {
        calls++;
        return fn(r);
      },
      sleep: async () => undefined,
      now: () => 0,
      isCancelled: () => cancelled,
      onSample: (_s, i) => {
        if (i === 2) cancelled = true;
      }
    });
    expect(samples).toHaveLength(3);
    expect(calls).toBe(3);
    expect(r.sent.filter((x) => x === '011f')).toHaveLength(1); // NO DATA is only requested once
  });
});
