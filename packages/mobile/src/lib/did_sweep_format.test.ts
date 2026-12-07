import { chunkSummaryText, maskVinBytes, sweepUnitLabel, toBundleDidSweep } from '@/lib/did_sweep_format';
import { bytesToHex } from '@/application/services/did_sweep_record';
import { chunkStatements, toChunkRow, toHitRow } from '@/services/did_sweep_repository';
import { anonymizeValue } from '@/lib/log_anonymizer';

const ascii = (s: string): number[] => [...Buffer.from(s, 'latin1')];
const FAKE_VIN = 'VSSZZZ6FZKR000001'; // invented test VIN

describe('SPEC 0065 AC5 VIN-like hits are masked in the bundle', () => {
  it('masks a VIN-like ASCII run inside a payload, keeping the length and the other bytes', () => {
    const payload = [0x01, 0x02, ...ascii(FAKE_VIN), 0x00];
    const masked = maskVinBytes(payload);
    expect(masked).toHaveLength(payload.length);
    expect(masked.slice(0, 2)).toEqual([0x01, 0x02]);
    expect(String.fromCharCode(...masked.slice(2, 19))).toBe('X'.repeat(17));
    expect(masked[19]).toBe(0x00);
  });

  it('leaves part numbers, hex-only runs and short ASCII alone', () => {
    for (const s of ['04C906264A', '0123456789ABCDEF01', 'KOMB', '5Q0907530AA']) {
      expect(maskVinBytes(ascii(s))).toEqual(ascii(s));
    }
  });

  it('toBundleDidSweep masks the hit hex and the whole context survives anonymizeValue unchanged otherwise', () => {
    const block = toBundleDidSweep({
      runs: [{ ecu: '714', start: 0xf180, end: 0xf1ff, doneUntil: 0xf1ff, startedAt: 1, updatedAt: 2 }],
      chunks: [],
      hits: [
        { ecu: '714', did: 'F1A0', hex: bytesToHex(ascii(FAKE_VIN)), length: 17, session: '01', firstSeenAt: 1, lastSeenAt: 2 },
        { ecu: '714', did: 'F187', hex: bytesToHex(ascii('5Q0920SIM01')), length: 11, session: '03', firstSeenAt: 1, lastSeenAt: 2 }
      ]
    });
    expect(block.hits[0]).toEqual({ ecu: '714', did: 'F1A0', hex: '58'.repeat(17), length: 17, session: '01' });
    expect(block.hits[1].hex).toBe(bytesToHex(ascii('5Q0920SIM01')));
    expect(JSON.stringify(block)).not.toContain(bytesToHex(ascii(FAKE_VIN)));
    expect(anonymizeValue(block)).toEqual(block);
  });
});

describe('SPEC 0071 RF7 bundle units and background', () => {
  const data = { runs: [{ ecu: '714', start: 0x1000, end: 0x10ff, doneUntil: 0x107f, startedAt: 1, updatedAt: 2 }], chunks: [], hits: [] };

  it('adds per-unit progress and the background settings, keeping runs[].doneUntil', () => {
    const units = [{ ecu: '714', name: 'Cuadro de instrumentos (714)', planned: 1662, done: 128, pct: 7, hits: 0, state: 'running' }];
    const background = { enabled: true, order: ['714'], share: 0.2 };
    const block = toBundleDidSweep(data, { units, background });
    expect(block).toMatchObject({ runs: [{ doneUntil: 0x107f }], units, background });
    expect(anonymizeValue(block)).toEqual(block);
  });

  it('without them the SPEC 0065 shape is unchanged', () => {
    expect(Object.keys(toBundleDidSweep(data)).sort()).toEqual(['chunks', 'hits', 'runs']);
  });
});

describe('SPEC 0065 RF6 texts', () => {
  it('chunk summary in Spanish', () => {
    expect(chunkSummaryText(0x1100, 0x11ff, { positive: 12, nrcCounts: { '31': 240, '22': 3, '33': 1 }, noResponse: 0, errors: 0 })).toBe(
      '0x1100-0x11FF: 12 respuestas, 240 no compatibles, 4 protegidos'
    );
    expect(chunkSummaryText(0xf180, 0xf1ff, { positive: 1, nrcCounts: { '12': 2 }, noResponse: 3, errors: 1 })).toBe(
      '0xF180-0xF1FF: 1 respuesta, 0 no compatibles, 0 protegidos, 2 rechazados, 3 sin respuesta, 1 con error'
    );
  });

  it('unit label adds the address when the name lacks it', () => {
    expect(sweepUnitLabel('7E0')).toMatch(/\(7E0\)$/);
    expect(sweepUnitLabel('7AA')).toBe('Centralita 7AA');
  });
});

describe('SPEC 0065 RF3/RF4 repository statements', () => {
  const record = {
    vehicleId: 'v',
    ecu: '7E0',
    start: 0x1100,
    end: 0x11ff,
    doneUntil: 0x11ff,
    at: 99,
    stats: { n: 256, positive: 1, nrcCounts: { '31': 255 }, noResponse: 0, errors: 0, durationMs: 30_000 },
    hits: [{ ecu: '7E0', did: '1146', bytesHex: 'AB'.repeat(30), length: 30, session: '01' as const }]
  };

  it('one transaction: progress upsert, chunk statistics, hit upsert with the full payload', () => {
    const st = chunkStatements(record);
    expect(st).toHaveLength(5);
    expect(st[0].sql).toMatch(/INSERT OR IGNORE INTO did_sweep_progress/);
    expect(st[1].sql).toMatch(/UPDATE did_sweep_progress SET done_until/);
    expect(st[1].params).toEqual([0x11ff, 99, 'v', '7E0', 0x1100, 0x11ff]);
    expect(st[2].params).toContain(JSON.stringify({ '31': 255 }));
    expect(st[3].params).toContain('AB'.repeat(30));
    expect(st[4].sql).toMatch(/UPDATE did_sweep_hits SET bytes_hex/);
    expect(st.every((s) => !/ON CONFLICT/.test(s.sql))).toBe(true);
  });

  it('a chunk without hits writes no hit rows', () => {
    expect(chunkStatements({ ...record, hits: [] })).toHaveLength(3);
  });

  it('rows map back, tolerating a broken NRC json', () => {
    expect(toChunkRow({ ecu: '7E0', range_start: 1, range_end: 2, n: 2, positive: 0, nrc_counts_json: 'x', no_response: 0, errors: 0, duration_ms: 5, at: 6 }).nrcCounts).toEqual({});
    expect(toHitRow({ ecu: '7E0', did: '00FF', bytes_hex: '01', length: 1, session: '03', first_seen_at: 1, last_seen_at: 2 }).session).toBe('03');
  });
});
