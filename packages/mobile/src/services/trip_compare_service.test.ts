import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import type { TripMeta, TripSample, TripSignal } from '@/lib/trip_format';
import { compareStoredTrips, decodeTrip, listComparableTrips, payloadLength, rawToBytes } from './trip_compare_service';
import { createMemoryTripStore } from './trip_repository';

const sig = (ref: string, bytes: number | null, decode: unknown = null): TripSignal => ({ ref, name: null, unit: null, decode, valid: null, display: null, tier: 'fast', bytes });
const def = (over: Partial<SensorDefinition>): SensorDefinition =>
  ({ kind: 'DID', code: '2612', name: 'Temp', nameEn: 'Temp', summary: '', unit: '°C', category: 'x', vizKind: 'line', decimals: 1, source: 'obdb', min: -40, max: 100, decode: { type: 'BYTES_LINEAR', bytes: 2, mul: 1, div: 10, offset: -40 }, ...over }) as SensorDefinition;

const SIGNALS = [sig('PID:0C', 2), sig('PID:0D', 1), sig('PID:04', 1), sig('PID:05', 1), sig('PID:0B', 1)];
const meta = (signals: TripSignal[], startedAt: number): TripMeta =>
  ({ startedAt, endedAt: null, endReason: null, appVersion: 't', signals, scheduler: { targetsMs: { fast: 1, medium: 1, slow: 1 }, periodsMs: { fast: 1, medium: 1, slow: 1 }, rps: null } }) as TripMeta;

/** Synthetic: town then road, everything read every 6 s. */
function samples(map: number): TripSample[] {
  const out: TripSample[] = [];
  for (let i = 0; i < 40; i++) {
    const t = i * 6000;
    const road = i >= 20;
    out.push([0, t, (road ? 2000 : 1800) * 4], [1, t, road ? 80 : 40], [2, t, 115], [3, t, 130], [4, t, map + (i % 2)]);
  }
  return out;
}

describe('decoding stored trips (SPEC 0087 AC4)', () => {
  it('restores the leading zero bytes and rejects what is not a payload', () => {
    expect(rawToBytes(5, 2)).toEqual(Buffer.from([0, 5]));
    expect(rawToBytes(0x024e, 1)).toEqual(Buffer.from([2, 0x4e]));
    expect(rawToBytes('00112233445566', 1)?.length).toBe(7);
    expect(rawToBytes('VIN-MASKED', 1)).toBeNull();
    expect(rawToBytes(-1, 1)).toBeNull();
  });

  it('finds the payload length when the stored formula read fewer bytes', () => {
    expect(payloadLength({ bytes: 1 }, 1, [0x90, 0x24e])).toBe(2);
    expect(payloadLength({ bytes: null }, 2, [3])).toBe(2);
  });

  it('decodes PID 14 from the voltage byte, not from the whole 2-byte integer', () => {
    const [s] = decodeTrip([sig('PID:14', 1)], [{ s: [[0, 0, 0xa38a], [0, 1000, 0x1bff]], e: [] }]);
    expect(s.points.map((p) => p.v)).toEqual([815, 135]);
  });

  it('uses the current catalog, not the formula stored with the trip', () => {
    const old = sig('DID:2612@746', 1, { type: 'BYTES_LINEAR', bytes: 1, mul: 1, div: 10, offset: 0 });
    const [s] = decodeTrip([old], [{ s: [[0, 0, 0x24e]], e: [] }], new Map([['DID:2612@746', def({})]]));
    expect(s.points[0].v).toBeCloseTo(19, 5);
  });

  it('drops values out of range, unknown codes and flags, and sorts by time', () => {
    const catalog = new Map([
      ['DID:2612@746', def({})],
      ['PID:41', def({ decode: { type: 'BITFIELD', bitPosition: 0 } })]
    ]);
    const out = decodeTrip([sig('DID:2612@746', 2), sig('DID:FFFF', 1), sig('PID:41', 1)], [{ s: [[0, 9000, 500], [0, 1000, 600], [0, 2000, 60000], [1, 0, 1], [2, 0, 1]], e: [] }], catalog);
    expect(out).toHaveLength(1);
    expect(out[0].points.map((p) => p.t)).toEqual([1000, 9000]);
  });
});

describe('compareStoredTrips', () => {
  it('reads both trips from the store and finds the shift', async () => {
    const store = createMemoryTripStore();
    const ids: number[] = [];
    for (const [i, map] of [40, 60].entries()) {
      const id = await store.createTrip(meta(SIGNALS, i));
      await store.appendChunk(id, 0, { s: samples(map), e: [] }, meta(SIGNALS, i));
      ids.push(id);
    }
    const c = await compareStoredTrips(ids[0], ids[1], store);
    expect(c.different.map((d) => d.ref)).toEqual(['PID:0B']);
    expect(c.different[0].b - c.different[0].a).toBeCloseTo(20, 5);
    await expect(compareStoredTrips(ids[0], 99, store)).rejects.toThrow('99');
  });

  it('lists finished trips with samples only', async () => {
    const store = createMemoryTripStore();
    const open = await store.createTrip(meta(SIGNALS, 1));
    await store.appendChunk(open, 0, { s: samples(1), e: [] }, meta(SIGNALS, 1));
    const empty = await store.createTrip(meta(SIGNALS, 2));
    await store.finishTrip(empty, { ...meta(SIGNALS, 2), endedAt: 3 });
    expect(await listComparableTrips(store)).toEqual([]);
    await store.finishTrip(open, { ...meta(SIGNALS, 1), endedAt: 9 });
    expect((await listComparableTrips(store)).map((t) => t.id)).toEqual([open]);
  });
});
