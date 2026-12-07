import { decodeLivePins, encodeLivePins, MAX_LARGE_PINS, migrateLegacyPins, pinRef, sizeOf, unpinRef, withLarge } from '@/lib/live_pins';
import { HOME_POLL_BUDGET, MAX_QUICK_TILES } from '@/lib/quick_access';
import { HOME_HEALTH_REFS } from '@/lib/home_summary';

describe('live pins (SPEC 0074)', () => {
  const pins = { large: ['PID:0C', 'PID:05'], small: ['PID:42'] };

  it('keeps the En vivo poll budget: health + large + small = 9', () => {
    expect(Object.keys(HOME_HEALTH_REFS).length + MAX_LARGE_PINS + MAX_QUICK_TILES).toBe(HOME_POLL_BUDGET);
    expect(HOME_POLL_BUDGET).toBe(9);
  });

  it('sizeOf reports the size or undefined', () => {
    expect(sizeOf(pins, 'PID:0C')).toBe('large');
    expect(sizeOf(pins, 'PID:42')).toBe('small');
    expect(sizeOf(pins, 'PID:0D')).toBeUndefined();
  });

  it('pins small and large, moving between sizes and keeping the lists disjoint', () => {
    const a = pinRef(pins, 'PID:0D', 'small');
    expect(a).toEqual({ changed: true, pins: { large: ['PID:0C', 'PID:05'], small: ['PID:42', 'PID:0D'] } });
    const b = pinRef(a.pins, 'PID:42', 'large');
    expect(b.pins).toEqual({ large: ['PID:0C', 'PID:05', 'PID:42'], small: ['PID:0D'] });
    const c = pinRef(b.pins, 'PID:0C', 'small');
    expect(c.pins).toEqual({ large: ['PID:05', 'PID:42'], small: ['PID:0D', 'PID:0C'] });
  });

  it('a large pin with 3 large is a no-op; the same size is unchanged', () => {
    const full = { large: ['PID:0C', 'PID:05', 'PID:0D'], small: ['PID:42'] };
    expect(pinRef(full, 'PID:42', 'large')).toEqual({ pins: full, changed: false });
    expect(pinRef(full, 'PID:0C', 'large')).toEqual({ pins: full, changed: false });
  });

  it('unpin removes from either list', () => {
    expect(unpinRef(pins, 'PID:05')).toEqual({ large: ['PID:0C'], small: ['PID:42'] });
    expect(unpinRef(pins, 'PID:42')).toEqual({ large: ['PID:0C', 'PID:05'], small: [] });
  });

  it('migration: pins large, favourites small minus overlap, duplicates removed, order kept', () => {
    expect(migrateLegacyPins(['PID:0C', 'PID:0C', 'IDE00193'], ['PID:42', 'PID:0C', 'DID:0030@7E1', 'PID:42'])).toEqual({
      v: 1,
      large: ['PID:0C', 'IDE00193'],
      small: ['PID:42', 'DID:0030@7E1']
    });
  });

  it('migration: never-configured pins stay null; nothing at all is an empty record', () => {
    expect(migrateLegacyPins(null, ['PID:05'])).toEqual({ v: 1, large: null, small: ['PID:05'] });
    expect(migrateLegacyPins([], [])).toEqual({ v: 1, large: [], small: [] });
  });

  it('withLarge drops small refs that resolved as large', () => {
    expect(withLarge({ v: 1, large: null, small: ['PID:0C', 'PID:42'] }, ['PID:0C'])).toEqual({ large: ['PID:0C'], small: ['PID:42'] });
  });

  it('encode/decode round trip', () => {
    const rec = { v: 1 as const, large: ['PID:0C'], small: ['DID:0030@7E1'] };
    expect(decodeLivePins(encodeLivePins(rec))).toEqual(rec);
    expect(decodeLivePins(encodeLivePins({ v: 1, large: null, small: [] }))).toEqual({ v: 1, large: null, small: [] });
  });

  it('decode drops unknown keys but keeps the rest of the record', () => {
    expect(decodeLivePins('{"v":1,"large":["DROP TABLE","PID:0C"],"small":[42,"PID:05"]}')).toEqual({ v: 1, large: ['PID:0C'], small: ['PID:05'] });
  });

  it.each([
    [undefined],
    [''],
    ['not json'],
    ['{"v":2,"large":[],"small":[]}'],
    ['{"v":1,"large":"PID:0C","small":[]}'],
    ['{"v":1,"large":[],"small":"PID:0C"}'],
    ['null']
  ])('decode rejects %p', (raw) => {
    expect(decodeLivePins(raw)).toBeNull();
  });
});
