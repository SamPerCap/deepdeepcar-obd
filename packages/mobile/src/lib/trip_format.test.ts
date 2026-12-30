import {
  FailRunTracker,
  TRIP_FORMAT,
  decodeTripFile,
  encodeTripFile,
  rawValue,
  selectTripSignals,
  type TripChunk,
  type TripMeta
} from './trip_format';

const META: TripMeta = {
  startedAt: Date.UTC(2026, 11, 6, 17, 30, 0),
  endedAt: Date.UTC(2026, 11, 6, 17, 30, 10),
  endReason: 'user',
  appVersion: '0.1.0',
  signals: [
    { ref: 'PID:0C', name: 'Engine speed', unit: 'rpm', decode: { type: 'BYTES_LINEAR', bytes: 2, mul: 1, div: 4, offset: 0 }, valid: [0, 16383.75], display: [0, 8000], tier: 'fast', bytes: 2 },
    { ref: 'DID:2203@714', name: 'Odometer', unit: 'km', decode: null, valid: null, display: null, tier: 'slow', bytes: 3 },
    { ref: 'DID:0042', name: null, unit: null, decode: null, valid: null, display: null, tier: 'slow', bytes: 8 }
  ],
  scheduler: { targetsMs: { fast: 500, medium: 7500, slow: 60000 }, periodsMs: { fast: 500, medium: 7500, slow: 60000 }, rps: 9.5 }
};

describe('rawValue (RF5)', () => {
  it('is the big-endian unsigned integer up to 6 bytes, uppercase hex beyond', () => {
    expect(rawValue([0x1a, 0xf8])).toBe(0x1af8);
    expect(rawValue([0xff, 0xff, 0xff, 0xff])).toBe(4294967295);
    expect(rawValue([1, 2, 3, 4, 5, 6])).toBe(0x010203040506);
    expect(rawValue([1, 2, 3, 4, 5, 6, 7])).toBe('01020304050607');
    expect(rawValue(new Uint8Array([0xab]))).toBe(0xab);
  });

  it('masks a VIN carried in a long raw (RF6)', () => {
    const vin = Buffer.from('WVWZZZ6RZEY000001', 'latin1');
    expect(rawValue([...vin])).toBe('VIN-MASKED');
  });
});

describe('encodeTripFile / decodeTripFile (RF5)', () => {
  const chunks: TripChunk[] = [
    { s: [[0, 0, 3200], [1, 50, 48213], [0, 600, 3300]], e: [[0, 'start', null, null]] },
    { s: [[0, 1100, 3400], [2, 1200, '0102030405060708']], e: [[1150, 'fail', 0, { r: 'Elm327Error:NO DATA', n: 3, last: 1180 }]] }
  ];

  it('writes signals once, columnar delta-encoded series and per-signal stats', () => {
    const file = encodeTripFile(META, chunks, 7);
    expect(file.format).toBe(TRIP_FORMAT);
    expect(file.version).toBe(1);
    expect(file.tripId).toBe(7);
    expect(file.startDay).toBe('2026-12-06');
    expect(file.durationMs).toBe(10_000);
    expect(file.series[0]).toEqual({ t: [0, 600, 500], v: [3200, 3300, 3400] });
    expect(file.series[1]).toEqual({ t: [50], v: [48213] });
    expect(file.series[2]).toEqual({ t: [1200], v: ['0102030405060708'] });
    expect(file.stats[0]).toEqual({ n: 3, fail: 3, hz: 0.3, failBy: { 'Elm327Error:NO DATA': 3 } });
    expect(file.stats[1]).toEqual({ n: 1, fail: 0, hz: 0.1, failBy: {} });
    expect(file.events).toHaveLength(2);
    expect(JSON.stringify(file)).not.toMatch(/2026-12-06T|17:30/); // only the start day, times relative
  });

  it('round-trips: decode gives back every sample with its absolute offset and raw', () => {
    const decoded = decodeTripFile(JSON.parse(JSON.stringify(encodeTripFile(META, chunks, 7))));
    expect(decoded.signals.map((s) => s.ref)).toEqual(['PID:0C', 'DID:2203@714', 'DID:0042']);
    expect(decoded.samples[0]).toEqual([
      { tMs: 0, raw: 3200 },
      { tMs: 600, raw: 3300 },
      { tMs: 1100, raw: 3400 }
    ]);
    expect(decoded.samples[2]).toEqual([{ tMs: 1200, raw: '0102030405060708' }]);
  });

  it('corrects the length of a stored trip whose values do not fit it', () => {
    const signals = [{ ...META.signals[0], ref: 'PID:14', bytes: 1 }, META.signals[1], { ...META.signals[2], bytes: null }, { ...META.signals[2], ref: 'PID:01', bytes: 0 }];
    const file = encodeTripFile({ ...META, signals }, [{ s: [[0, 0, 128], [0, 500, 0x8e7d], [1, 600, 5], [2, 700, 300], [3, 800, 0x07e500]], e: [] }], 7);
    expect(file.signals.map((s) => s.bytes)).toEqual([2, 3, null, null]); // PID 01: a minimum of 3 is not its length (4)
    expect(signals[0].bytes).toBe(1);
  });

  it('rejects a file of another format or version', () => {
    expect(() => decodeTripFile({ format: 'ddc-bundle', version: 1 })).toThrow();
    expect(() => decodeTripFile({ ...encodeTripFile(META, [], 1), version: 2 })).toThrow();
  });
});

describe('FailRunTracker (RF5 events)', () => {
  it('merges a run of the same failure and starts a new event after a success or a new reason', () => {
    const t = new FailRunTracker();
    const e1 = t.fail(0, 100, 'Elm327Error:NO DATA');
    expect(e1).toEqual([100, 'fail', 0, { r: 'Elm327Error:NO DATA', n: 1, last: 100 }]);
    expect(t.fail(0, 200, 'Elm327Error:NO DATA')).toBeNull();
    expect(e1?.[3]).toEqual({ r: 'Elm327Error:NO DATA', n: 2, last: 200 });
    expect(t.fail(0, 300, 'TimeoutError')).not.toBeNull();
    t.success(0);
    expect(t.fail(0, 400, 'TimeoutError')).not.toBeNull();
    t.closeAll();
    expect(t.fail(0, 500, 'TimeoutError')).not.toBeNull();
  });

  it('merges decode failures too, keeping the first raw hex, and counts them in the stats', () => {
    const t = new FailRunTracker();
    const e = t.fail(0, 100, 'InvalidSensorDataError', 'decode_fail', { raw: '1A' });
    expect(t.fail(0, 200, 'InvalidSensorDataError', 'decode_fail', { raw: '1B' })).toBeNull();
    expect(e).toEqual([100, 'decode_fail', 0, { r: 'InvalidSensorDataError', n: 2, last: 200, raw: '1A' }]);
    expect(t.fail(0, 300, 'InvalidSensorDataError')).not.toBeNull(); // a transport failure is another run
    const file = encodeTripFile(META, [{ s: [], e: [e as never] }], 1);
    expect(file.stats[0]).toMatchObject({ fail: 2, failBy: { InvalidSensorDataError: 2 } });
  });
});

describe('selectTripSignals (RF2/RF6)', () => {
  const defs: Record<string, { name: string; nameEn: string; unit: string; decode: unknown; min?: number; max?: number; display?: { min: number; max: number }; vizKind: string; category: string }> = {
    'PID:0C': { name: 'Régimen', nameEn: 'Engine speed', unit: 'rpm', decode: { type: 'BYTES_LINEAR', bytes: 2, mul: 1, div: 4, offset: 0 }, min: 0, max: 16383.75, display: { min: 0, max: 8000 }, vizKind: 'gauge', category: 'Motor' },
    'PID:05': { name: 'Refrigerante', nameEn: 'Coolant', unit: '°C', decode: { type: 'BYTES_LINEAR', bytes: 1, mul: 1, div: 1, offset: -40 }, min: -40, max: 215, vizKind: 'line', category: 'Motor' },
    'DID:2203@714': { name: 'Odómetro', nameEn: 'Odometer', unit: 'km', decode: { type: 'BYTES_LINEAR', bytes: 3, mul: 1, div: 1, offset: 0 }, min: 0, max: 16777215, vizKind: 'value', category: 'Vehículo' }
  };
  const lookup = (key: string) => defs[key];
  const code = (kind: 'PID' | 'DID', id: string, ecuAddress: string, status = 'SUPPORTED', payloadLength?: number) => ({ kind, id, ecuAddress, status, payloadLength });

  it('keeps SUPPORTED codes of every unit, drops bitmaps, rejected codes, F1xx identification and PIDs of other ECUs', () => {
    const signals = selectTripSignals(
      [
        code('PID', '00', '7E0'),
        code('PID', '0C', '7E0'),
        code('PID', '05', '7E0'),
        code('PID', '0D', '7E0', 'NOT_SUPPORTED'),
        code('PID', '0C', '7E1'),
        code('DID', 'F190', '7E0', 'SUPPORTED', 17),
        code('DID', 'F187', '714', 'SUPPORTED', 11),
        code('DID', '2203', '714', 'SUPPORTED', 3),
        code('DID', '0042', '7E0', 'SUPPORTED', 8)
      ],
      lookup
    );
    expect(signals.map((s) => s.ref)).toEqual(['PID:0C', 'PID:05', 'DID:0042', 'DID:2203@714']);
    expect(signals.map((s) => s.tier)).toEqual(['fast', 'medium', 'slow', 'slow']);
    expect(signals[0]).toMatchObject({ name: 'Engine speed', unit: 'rpm', valid: [0, 16383.75], display: [0, 8000], bytes: 2 });
    expect(signals[2]).toMatchObject({ name: null, unit: null, decode: null, bytes: 8 });
  });

  it('records the length of the answer when the formula reads only its first bytes', () => {
    const signals = selectTripSignals([code('PID', '05', '7E0', 'SUPPORTED', 2), code('PID', '0C', '7E0', 'SUPPORTED', 0), code('PID', '01', '7E0', 'SUPPORTED', 0)], lookup);
    expect(signals.map((s) => [s.ref, s.bytes, (s.decode as { bytes: number } | null)?.bytes])).toEqual([
      ['PID:05', 2, 1],
      ['PID:0C', 2, 2],
      ['PID:01', null, undefined] // discovery reads no PID value and there is no formula
    ]);
  });
});
