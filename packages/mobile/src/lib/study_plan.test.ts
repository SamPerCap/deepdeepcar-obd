import type { TripSignal } from '@/lib/trip_format';
import { STUDY_GROUP_SIZE, mergeStudyRecord, parseStudyRecord, planStudyGroups, studyCandidates, studySignals } from './study_plan';

const signal = (ref: string, over: Partial<TripSignal> = {}): TripSignal => ({
  ref, name: null, unit: null, decode: null, valid: null, display: null, tier: 'slow', bytes: 2, ...over
});
const did = (i: number, unit = ''): string => `DID:${(0x1000 + i).toString(16).toUpperCase()}${unit}`;

describe('study_plan (SPEC 0083 AC3)', () => {
  it('takes only uncatalogued DIDs of 1 to 4 bytes', () => {
    const refs = studyCandidates([
      signal('PID:03'),
      signal('DID:1001'),
      signal('DID:11BD', { decode: { type: 'BYTES_LINEAR', bytes: 2 } }),
      signal('DID:1002', { bytes: 4 }),
      signal('DID:1003', { bytes: 5 }),
      signal('DID:1004', { bytes: null }),
      signal('DID:1005', { bytes: 0 }),
      signal('DID:F190', { bytes: 4 }),
      signal('DID:F1AB@714', { bytes: 2 }),
      signal('DID:2216@714', { bytes: 3 })
    ]);
    expect(refs).toEqual(['DID:1001', 'DID:1002', 'DID:2216@714']);
  });

  it('orders changed, then never judged, then never changed; the least read first; then discovery order', () => {
    const refs = ['DID:A001', 'DID:A002', 'DID:A003', 'DID:A004', 'DID:A005', 'DID:A006'];
    const record = {
      'DID:A001': { n: 80, changed: false },
      'DID:A003': { n: 50, changed: true },
      'DID:A004': { n: 3, changed: true },
      'DID:A006': { n: 1, changed: false }
    };
    // A single read cannot tell whether the code changes: A006 is still not judged.
    expect(planStudyGroups(refs, record, 1).map((g) => g[0])).toEqual(['DID:A004', 'DID:A003', 'DID:A002', 'DID:A005', 'DID:A006', 'DID:A001']);
  });

  it('cuts groups of 12 and keeps the codes of one header together inside each', () => {
    const refs = Array.from({ length: 30 }, (_, i) => did(i, i % 3 === 0 ? '@714' : ''));
    const groups = planStudyGroups(refs, {});
    expect(STUDY_GROUP_SIZE).toBe(12);
    expect(groups.map((g) => g.length)).toEqual([12, 12, 6]);
    expect(groups.flat().sort()).toEqual([...refs].sort());
    for (const g of groups) {
      const units = g.map((r) => r.split('@')[1] ?? '');
      expect(units.filter((u, i) => i > 0 && u !== units[i - 1])).toHaveLength(1);
    }
  });

  it('has no groups without candidates', () => {
    expect(planStudyGroups([], {})).toEqual([]);
  });

  it('the signals of a study trip: references the car offers plus the candidates, in the original order', () => {
    const all = ['PID:0C', 'PID:0D', 'PID:0E', 'PID:05', 'DID:113F', 'DID:1001', 'DID:11BD'].map((r) =>
      signal(r, r === 'DID:1001' ? {} : { decode: { type: 'BYTES_LINEAR' } })
    );
    expect(studySignals(all).map((s) => s.ref)).toEqual(['PID:0C', 'PID:0D', 'PID:05', 'DID:113F', 'DID:1001', 'DID:11BD']);
  });

  it('merges reads and changes into the record', () => {
    expect(
      mergeStudyRecord({ 'DID:A': { n: 3, changed: true }, 'DID:B': { n: 1, changed: false } }, { 'DID:A': { n: 40, changed: false }, 'DID:C': { n: 2, changed: true } })
    ).toEqual({ 'DID:A': { n: 43, changed: true }, 'DID:B': { n: 1, changed: false }, 'DID:C': { n: 2, changed: true } });
  });

  it('a corrupt record is empty, and a corrupt entry is dropped', () => {
    for (const bad of [null, undefined, '', '{', '[]', '3', 'null']) expect(parseStudyRecord(bad)).toEqual({});
    expect(parseStudyRecord('{"DID:A":{"n":2,"changed":true},"DID:B":{"n":"x"},"DID:C":null,"DID:D":{"n":-1,"changed":false}}')).toEqual({ 'DID:A': { n: 2, changed: true } });
  });
});
