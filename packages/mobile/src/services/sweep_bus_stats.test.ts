jest.mock('@/lib/logger', () => ({ logInfo: jest.fn(), logWarn: jest.fn() }));
import { SweepBusMeter, sweepBurstObserver } from '@/services/sweep_bus_stats';
import { SWEEP_PACING } from '@/config/did_sweep_ranges';

/** SPEC 0071 RF4/RF7 — bus time of the sweep, the burst in progress included. */
describe('SweepBusMeter', () => {
  it('counts held time per burst and the burst in progress', () => {
    const m = new SweepBusMeter();
    m.acquired(1000);
    expect(m.busyAt(1300)).toBe(300);
    m.released(3, 1400);
    expect(m.busyAt(5000)).toBe(400);
    m.acquired(6000);
    expect(m.stats(6100)).toEqual({ requests: 3, busyMs: 500, share: SWEEP_PACING.tripShare });
  });

  it('the observer feeds the meter with its clock', () => {
    const m = new SweepBusMeter();
    let now = 0;
    const o = sweepBurstObserver(m, () => now);
    o.acquired();
    now = 250;
    o.released(2, 250);
    expect(m.stats(1000)).toMatchObject({ requests: 2, busyMs: 250 });
  });
});
