import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import { loadVagCandidates } from '@/infrastructure/vag_candidate_loader';
import { buildExplorerItems, formulaText, matchesQuery, valueText, type ExplorerItem, type ReadSlot } from '@/lib/explorer_view';
import { candidateValueText } from '@/lib/vag_candidate_view';
import type { ProbableCandidate } from '@/core/value_objects/vag_candidate';

/** SPEC 0085 AC5: what Sensores says about codes with a candidate formula. */

const item = (id: string, bytes: number[], ecuAddress = '7E0', status: 'SUPPORTED' | 'NOT_SUPPORTED' = 'SUPPORTED'): ExplorerItem =>
  buildExplorerItems(
    [DiscoveredCode.create({ kind: 'DID', id, ecuAddress, status, ...(status === 'SUPPORTED' ? { payloadLength: bytes.length, sampleBytes: bytes } : {}) })],
    catalogIndex(),
    loadVagCandidates()
  )[0];
const raw = (did: string, rawHex: string): ReadSlot => ({ ok: true, at: 1, dto: { did, value: 2, unit: '', withinRange: true, range: [0, 0], rawHex } });
const probable = (key: string): ProbableCandidate => loadVagCandidates().get(key) as ProbableCandidate;

describe('candidates in Sensores', () => {
  it('confirmed is a normal sensor with its source', () => {
    const i = item('1124', [1, 2]);
    expect(i.name).toBe('Velocidad del árbol de levas');
    expect(i.origin).toBe('oem');
    expect(i.candidate).toBeUndefined();
    expect(i.description).toContain('CC BY-SA 4.0');
  });

  it('probable says it is unconfirmed, stays unknown and lists raw bytes', () => {
    const i = item('177D', [1, 2]);
    expect(i.name).toBe('Presión de aceite (sin confirmar)');
    expect(i.definition).toBeUndefined();
    expect(i.origin).toBe('unknown');
    expect(i.description).toMatch(/sin confirmar/i);
    expect(i.description).toContain('CC BY-SA 4.0');
    expect(valueText(i, raw('DID:177D', '0ABC'))).toBe('0A BC');
    expect(matchesQuery(i, 'presion aceite')).toBe(true);
  });

  it('rejected keeps no name and explains why', () => {
    const i = item('1004', [1, 2]);
    expect(i.name).toBe('Dato sin identificar');
    expect(i.description).toContain('se ha descartado');
    expect(i.description).toContain('temperatura exterior');
    expect(valueText(i, raw('DID:1004', '0ABC'))).toBe('0A BC');
  });

  it('the same number on another unit, or a code the car does not offer, has no candidate', () => {
    expect(item('177D', [1, 2], '714').candidate).toBeUndefined();
    expect(item('177D', [], '7E0', 'NOT_SUPPORTED').candidate).toBeUndefined();
  });
});

describe('unconfirmed value', () => {
  it('value with the decimals of its formula, or why there is none', () => {
    expect(candidateValueText(probable('DID:177D'), '0BB8')).toBe('≈ 300,0 kPa');
    expect(candidateValueText(probable('DID:1511'), '64')).toBe('≈ 27,0 °C');
    expect(candidateValueText(probable('DID:1715'), '0002')).toBe('≈ 2 (unidad desconocida)');
    expect(candidateValueText(probable('DID:177D'), '0B')).toBe('Sin valor: la respuesta no encaja con la fórmula');
    expect(candidateValueText(probable('DID:177D'), undefined)).toBe('Sin lectura todavía');
  });

  it('formula text', () => {
    expect(formulaText(probable('DID:177D'))).toBe('(A·256+B) (con signo) × 1 / 10 + 0 → kPa');
  });
});
