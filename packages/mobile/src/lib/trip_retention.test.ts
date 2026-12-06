import { MAX_TRIPS, planTripPurge } from './trip_retention';

const trip = (id: number, bytes = 1000) => ({ id, startedAt: 1000 + id, bytes });

describe('planTripPurge (SPEC 0069 RF4)', () => {
  it('keeps the MAX_TRIPS most recent and purges the oldest', () => {
    const trips = Array.from({ length: MAX_TRIPS + 3 }, (_, i) => trip(i + 1));
    expect(planTripPurge(trips).sort((a, b) => a - b)).toEqual([1, 2, 3]);
  });

  it('purges by total size, oldest first', () => {
    const trips = [trip(1, 30), trip(2, 30), trip(3, 30)];
    expect(planTripPurge(trips, { maxBytes: 70 })).toEqual([1]);
  });

  it('never purges the active trip, even when it alone exceeds the caps', () => {
    const trips = [trip(1, 10), trip(2, 500)];
    expect(planTripPurge(trips, { maxBytes: 100, activeId: 2 })).toEqual([1]); // the active one fills the cap
    expect(planTripPurge(trips, { keep: 1, activeId: 1 })).toEqual([]);
    expect(planTripPurge([trip(1), trip(2), trip(3)], { keep: 1, activeId: 1 })).toEqual([2]);
  });

  it('purges nothing when everything fits', () => {
    expect(planTripPurge([trip(1), trip(2)])).toEqual([]);
    expect(planTripPurge([])).toEqual([]);
  });
});
