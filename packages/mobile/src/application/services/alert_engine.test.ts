/** SPEC 0050 — alert engine: debounce, hysteresis, cooldown. Oracles from ALERT_THRESHOLDS/ALERT_RULES. */
import fc from 'fast-check';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import { AlertEngine, ALERT_RULES, ALERT_THRESHOLDS as A, type AlertInput } from './alert_engine';

const hold = (id: string): number => ALERT_RULES.find((r) => r.id === id)!.holdMs;
const input = (p: Partial<AlertInput>): AlertInput => ({ coolantC: 90, voltage: 14, rpm: 800, ...p });

function run(engine: AlertEngine, samples: Array<[number, Partial<AlertInput>]>): string[] {
  return samples.flatMap(([t, p]) => engine.evaluate(input(p), t).map((a) => `${t}:${a.id}`));
}

describe('AlertEngine', () => {
  it('overheating fires only after sustained holdMs', () => {
    const e = new AlertEngine();
    const h = hold('overheat');
    expect(run(e, [[0, { coolantC: A.overheatC }], [h - 1, { coolantC: A.overheatC }], [h, { coolantC: A.overheatC }]])).toEqual([`${h}:overheat`]);
  });

  it('a spike that drops before holdMs does not fire (debounce)', () => {
    const e = new AlertEngine();
    const h = hold('overheat');
    expect(run(e, [[0, { coolantC: 115 }], [h - 1, { coolantC: 95 }], [h, { coolantC: 115 }], [h + 1, { coolantC: 115 }]])).toEqual([]);
  });

  it('does not repeat without re-arming (hysteresis) nor within the cooldown', () => {
    const e = new AlertEngine();
    const h = hold('overheat');
    const hot = { coolantC: A.overheatC };
    const between = { coolantC: A.overheatClearC }; // not cleared yet (< clear is what re-arms)
    const out = run(e, [
      [0, hot],
      [h, hot], // fires
      [h + 1, between],
      [h + 2, hot],
      [h + 2 + h, hot], // no re-arm → no
      [h + 3 + h, { coolantC: A.overheatClearC - 1 }], // re-arms
      [h + 4 + h, hot],
      [h + 4 + 2 * h, hot], // re-armed but within the cooldown → no
      [h + A.cooldownMs, hot] // outside the cooldown → yes
    ]);
    expect(out).toEqual([`${h}:overheat`, `${h + A.cooldownMs}:overheat`]);
  });

  it('low voltage only with the engine running', () => {
    const h = hold('lowVoltage');
    const off = new AlertEngine();
    expect(run(off, [[0, { voltage: 11, rpm: 0 }], [h, { voltage: 11, rpm: 0 }]])).toEqual([]);
    const on = new AlertEngine();
    expect(run(on, [[0, { voltage: A.lowVoltage - 0.01 }], [h, { voltage: A.lowVoltage - 0.01 }]])).toEqual([`${h}:lowVoltage`]);
  });

  it('cold engine revved', () => {
    const e = new AlertEngine();
    const h = hold('coldHighRpm');
    const cold = { coolantC: A.coldC - 1, rpm: A.coldRpm + 1 };
    expect(run(e, [[0, cold], [h, cold]])).toEqual([`${h}:coldHighRpm`]);
  });

  it('property: no data (all null) never fires', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 10_000_000 }), { maxLength: 50 }), (ts) => {
        const e = new AlertEngine();
        const fired = [...ts].sort((a, b) => a - b).flatMap((t) => e.evaluate({ coolantC: null, voltage: null, rpm: null }, t));
        expect(fired).toEqual([]);
      })
    );
  });

  it('property: values in the safe zone never fire', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ c: fc.integer({ min: A.coldC, max: A.overheatC - 1 }), v: fc.double({ min: A.lowVoltage, max: A.highVoltage, noNaN: true }), r: fc.integer({ min: 0, max: 7000 }) }), { maxLength: 40 }),
        (xs) => {
          const e = new AlertEngine();
          const fired = xs.flatMap((x, i) => e.evaluate({ coolantC: x.c, voltage: x.v, rpm: x.r }, i * 1000));
          expect(fired).toEqual([]);
        }
      )
    );
  });
});

describe('coherence with the catalog thresholds (UI step 8 leftovers, §45)', () => {
  it('the overheating alert fires at the PID 05 Problem level and re-arms at its Check level', () => {
    const t = catalogIndex().get('PID:05')?.thresholds;
    expect(t && 'dangerHigh' in t ? t.dangerHigh : null).toBe(A.overheatC);
    expect(t && 'warnHigh' in t ? t.warnHigh : null).toBe(A.overheatClearC);
  });
});
