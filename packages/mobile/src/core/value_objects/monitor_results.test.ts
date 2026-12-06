import {
  isMonitorBitmapMid,
  monitorName,
  MonitorParseError,
  parseMonitorBitmap,
  parseMonitorResults,
  scaleUas,
  UAS_TABLE
} from '@/core/value_objects/monitor_results';

/** 9-byte block from raw 16-bit numbers. */
const block = (mid: number, tid: number, uas: number, value: number, min: number, max: number): number[] => [
  mid, tid, uas, value >> 8, value & 0xff, min >> 8, min & 0xff, max >> 8, max & 0xff
];

/** Bitmap bytes A-D marking `mids` relative to `base` (bit 7 of A = base+1). */
function bitmap(base: number, mids: number[]): number[] {
  const bytes = [0, 0, 0, 0];
  for (const mid of mids) {
    const i = mid - base - 1;
    bytes[i >> 3] |= 0x80 >> (i & 7);
  }
  return [0x46, base, ...bytes];
}

describe('parseMonitorBitmap', () => {
  it('returns exactly the marked MIDs, including the next bitmap', () => {
    const mids = [0x01, 0x02, 0x05, 0x10, 0x1f, 0x20];
    expect(parseMonitorBitmap(bitmap(0x00, mids), 0x00)).toEqual(mids);
    expect(parseMonitorBitmap(bitmap(0xa0, [0xa2, 0xa3, 0xa4]), 0xa0)).toEqual([0xa2, 0xa3, 0xa4]);
  });
  it('rejects a bitmap for another base or a cut answer', () => {
    expect(() => parseMonitorBitmap(bitmap(0x20, [0x21]), 0x00)).toThrow(MonitorParseError);
    expect(() => parseMonitorBitmap([0x46, 0x00, 0x80], 0x00)).toThrow(MonitorParseError);
  });
  it('bitmap MIDs are the multiples of 0x20', () => {
    expect([0x00, 0x20, 0xa0, 0xe0].every(isMonitorBitmapMid)).toBe(true);
    expect([0x01, 0x21, 0xa3].some(isMonitorBitmapMid)).toBe(false);
  });
});

describe('scaleUas', () => {
  it.each(Object.keys(UAS_TABLE).map(Number))('UAS 0x%s: raw × scale + offset, two\'s complement when signed', (id) => {
    const uas = UAS_TABLE[id];
    for (const raw of [0x0000, 0x0001, 0x7fff, 0x8000, 0xffff]) {
      const r = scaleUas(id, raw);
      if (id === 0x2e) {
        expect(r.value).toBe(raw === 0 ? 0 : 1);
        continue;
      }
      const n = uas.signed && raw >= 0x8000 ? raw - 0x10000 : raw;
      expect(r.value).toBeCloseTo(n * uas.scale + (uas.offset ?? 0), 9);
      expect(r.unit).toBe(uas.unit);
      expect(r.scaled).toBe(true);
    }
  });
  it('an id outside the subset gives the raw value without unit', () => {
    expect(scaleUas(0x50, 1234)).toEqual({ value: 1234, unit: '', scaled: false });
  });
});

describe('parseMonitorResults', () => {
  it('several 9-byte blocks with min/max and pass/fail', () => {
    // A3 misfire counts (UAS 0x24): 12 against max 10 → fail; A2: 0 within 0..10 → pass.
    const resp = [0x46, ...block(0xa2, 0x0b, 0x24, 0, 0, 10), ...block(0xa3, 0x0b, 0x24, 12, 0, 10)];
    const tests = parseMonitorResults(resp);
    expect(tests.map((t) => [t.mid, t.tid, t.value, t.min, t.max, t.pass])).toEqual([
      [0xa2, 0x0b, 0, 0, 10, true],
      [0xa3, 0x0b, 12, 0, 10, false]
    ]);
  });
  it('scales value and limits with the same UAS (signed °C example computed from the table)', () => {
    const raw = { v: 0xff38, min: 0xfc18, max: 0x03e8 }; // -200, -1000, 1000 raw
    const [t] = parseMonitorResults([0x46, ...block(0x01, 0x01, 0x96, raw.v, raw.min, raw.max)]);
    const s = UAS_TABLE[0x96].scale;
    expect(t.value).toBeCloseTo(-200 * s, 9);
    expect(t.min).toBeCloseTo(-1000 * s, 9);
    expect(t.max).toBeCloseTo(1000 * s, 9);
    expect(t).toMatchObject({ unit: '°C', pass: true, scaled: true });
  });
  it('limits are inclusive', () => {
    const [atMin, atMax] = parseMonitorResults([0x46, ...block(0x21, 1, 0x01, 5, 5, 9), ...block(0x21, 2, 0x01, 9, 5, 9)]);
    expect(atMin.pass && atMax.pass).toBe(true);
  });
  it('rejects a cut block or another service', () => {
    expect(() => parseMonitorResults([0x46, ...block(0x01, 1, 1, 0, 0, 0).slice(0, 8)])).toThrow(MonitorParseError);
    expect(() => parseMonitorResults([0x7f, 0x06, 0x12])).toThrow(MonitorParseError);
  });
});

describe('monitorName', () => {
  it('names the SPEC ranges in Spanish and falls back to the hex id', () => {
    expect(monitorName(0x01)).toBe('Sonda lambda banco 1 sensor 1');
    expect(monitorName(0x06)).toBe('Sonda lambda banco 2 sensor 2');
    expect(monitorName(0x21)).toBe('Catalizador banco 1');
    expect(monitorName(0x35)).toBe('Distribución variable banco 1');
    expect(monitorName(0x3c)).toMatch(/EVAP/);
    expect(monitorName(0x41)).toBe('Calentador de la sonda lambda banco 1 sensor 1');
    expect(monitorName(0xa1)).toBe('Fallos de encendido (general)');
    expect(monitorName(0xa3)).toBe('Fallos de encendido cilindro 2');
    expect(monitorName(0x90)).toBe('Monitor 90');
  });
});
