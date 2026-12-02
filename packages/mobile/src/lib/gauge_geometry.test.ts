import { arcPath, gaugeZones, polar, zoneAt } from './gauge_geometry';

describe('polar', () => {
  it('0 degrees = top, 90 = right', () => {
    const p = polar(100, 100, 50, 0);
    expect(p.x).toBeCloseTo(100);
    expect(p.y).toBeCloseTo(50);
    const r = polar(100, 100, 50, 90);
    expect(r.x).toBeCloseTo(150);
    expect(r.y).toBeCloseTo(100);
  });
});

describe('arcPath', () => {
  it('starts and ends at the polar points; large-arc if > 180', () => {
    const d = arcPath(100, 100, 70, -135, 135);
    const a = polar(100, 100, 70, -135);
    const b = polar(100, 100, 70, 135);
    expect(d).toBe(`M${a.x.toFixed(2)} ${a.y.toFixed(2)}A70 70 0 1 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`);
    expect(arcPath(100, 100, 70, 0, 90)).toContain(' 0 0 1 ');
  });
  it('empty arc or NaN -> ""', () => {
    expect(arcPath(100, 100, 70, 10, 10)).toBe('');
    expect(arcPath(100, 100, 70, NaN, 10)).toBe('');
  });
});

describe('gaugeZones', () => {
  const th = [
    { limit: 18, state: 'ok' as const, text: 'Normal' },
    { limit: 25, state: 'warn' as const, text: 'Elevada' },
    { state: 'danger' as const, text: 'Critica' }
  ];
  it('splits [min,max] by the limits', () => {
    expect(gaugeZones(0, 30, th)).toEqual([
      { from: 0, to: 18, state: 'ok' },
      { from: 18, to: 25, state: 'warn' },
      { from: 25, to: 30, state: 'danger' }
    ]);
  });
  it('limits outside the range are clipped and empty zones are omitted', () => {
    expect(gaugeZones(20, 24, th)).toEqual([{ from: 20, to: 24, state: 'warn' }]);
  });
  it('no thresholds or invalid range -> []', () => {
    expect(gaugeZones(0, 10, null)).toEqual([]);
    expect(gaugeZones(5, 5, th)).toEqual([]);
    expect(gaugeZones(NaN, 5, th)).toEqual([]);
  });
  it('zoneAt returns the state of the value', () => {
    const z = gaugeZones(0, 30, th);
    expect(zoneAt(z, 10)).toBe('ok');
    expect(zoneAt(z, 18)).toBe('warn');
    expect(zoneAt(z, 99)).toBe('danger');
    expect(zoneAt(z, -5)).toBe('ok');
    expect(zoneAt([], 3)).toBeNull();
  });
});
