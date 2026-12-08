import type { TripStatus } from '@/services/trip_logger';
import {
  TRIP_NOTIFICATION_RECONNECTING,
  TRIP_NOTIFICATION_STARTING,
  tripNotificationText
} from './trip_notification';

const START = 1_000_000;

function status(over: Partial<TripStatus> = {}): TripStatus {
  return {
    active: true,
    tripId: 1,
    startedAt: START,
    samples: 0,
    signals: 51,
    activeSignals: 40,
    rps: null,
    sps: null,
    reconnects: 0,
    endReason: null,
    ...over
  };
}

/** Oracle for the separator, computed independently of the implementation (§14). */
function dotted(n: number): string {
  const digits = String(n).split('').reverse();
  const out: string[] = [];
  digits.forEach((d, i) => {
    if (i > 0 && i % 3 === 0) out.push('.');
    out.push(d);
  });
  return out.reverse().join('');
}

describe('tripNotificationText (SPEC 0078 RF3)', () => {
  it('says the adapter is reconnecting without a session, whatever the status', () => {
    expect(tripNotificationText(status({ samples: 10 }), false, START)).toBe(TRIP_NOTIFICATION_RECONNECTING);
    expect(tripNotificationText(null, false, START)).toBe(TRIP_NOTIFICATION_RECONNECTING);
  });

  it('shows a starting text before the first status', () => {
    expect(tripNotificationText(null, true, START)).toBe(TRIP_NOTIFICATION_STARTING);
    expect(tripNotificationText(status({ startedAt: null }), true, START)).toBe(TRIP_NOTIFICATION_STARTING);
  });

  it('floors the elapsed minutes', () => {
    const elapsedMs = 12 * 60_000 + 59_000;
    const text = tripNotificationText(status(), true, START + elapsedMs);
    expect(text.startsWith(`${Math.floor(elapsedMs / 60_000)} min · `)).toBe(true);
  });

  it.each([0, 7, 999, 1000, 3412, 12345, 1234567])('groups %i samples with dots', (samples) => {
    expect(tripNotificationText(status({ samples }), true, START)).toContain(` ${dotted(samples)} lecturas `);
  });

  it('uses sps, then rps, then a dash for the rate', () => {
    expect(tripNotificationText(status({ sps: 12.4, rps: 10.5 }), true, START)).toMatch(/· 12 lect\/s$/);
    expect(tripNotificationText(status({ sps: null, rps: 10.5 }), true, START)).toMatch(/· 11 lect\/s$/);
    expect(tripNotificationText(status({ sps: undefined, rps: null }), true, START)).toMatch(/· — lect\/s$/);
    expect(tripNotificationText(status({ sps: Number.NaN, rps: null }), true, START)).toMatch(/· — lect\/s$/);
  });

  it('never shows negative minutes on a clock step back', () => {
    expect(tripNotificationText(status(), true, START - 5000)).toMatch(/^0 min/);
  });
});
