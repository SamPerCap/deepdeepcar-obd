/**
 * SPEC 0034 (contract §8.1) — identified_catalog.ts: React-free core of RF1.
 * `discovery_repository` is mocked; the rest of the chain (identifyCodes,
 * 0032 catalog, fallbackVagSensors) is real and pure.
 */
const mockLoadReport = jest.fn();
jest.mock('@/services/discovery_repository', () => ({
  loadDiscoveryReport: (...a: unknown[]) => mockLoadReport(...a)
}));

import { loadIdentifiedCatalog, fallbackCatalog } from './identified_catalog';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import type { DiscoveredCodeProps } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import type { IdentifiedKnownSensor, UnidentifiedSensor } from '@/lib/identify_codes';

function supported(kind: DiscoveredCodeProps['kind'], id: string, sampleBytes: number[]): DiscoveredCode {
  return DiscoveredCode.create({
    kind,
    id,
    ecuAddress: '7E0',
    status: 'SUPPORTED',
    payloadLength: sampleBytes.length,
    sampleBytes
  });
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('loadIdentifiedCatalog (SPEC 0034 RF1)', () => {
  it('queries the pair (LOCAL_VEHICLE_ID, 7E0)', async () => {
    mockLoadReport.mockResolvedValue(null);

    await loadIdentifiedCatalog();

    expect(mockLoadReport).toHaveBeenCalledWith('seat-ibiza-6f', '7E0');
  });

  it('CA1: crosses the discovery with the catalog and only exposes SUPPORTED', async () => {
    const report = DiscoveryReport.create('seat-ibiza-6f', '7E0', [
      supported('PID', '0C', [0x1a, 0xf8]),
      supported('PID', '0D', [0x78]),
      supported('DID', '0093', [0x18]),
      supported('PID', 'AB', [0x01, 0x02]),
      DiscoveredCode.create({ kind: 'PID', id: '05', ecuAddress: '7E0', status: 'NOT_SUPPORTED' }),
      DiscoveredCode.create({ kind: 'DID', id: '0001', ecuAddress: '7E0', status: 'LOCKED', nrc: 0x33 })
    ]);
    mockLoadReport.mockResolvedValue(report);

    const result = await loadIdentifiedCatalog();

    expect(result.source).toBe('discovery');
    expect(result.sensors).toHaveLength(4);
    const [s0, s1, s2, s3] = result.sensors;
    expect(s0.identified).toBe(true);
    expect((s0 as IdentifiedKnownSensor).definition.name).toBe('Régimen del motor');
    expect(s1.identified).toBe(true);
    expect((s1 as IdentifiedKnownSensor).definition.name).toBe('Velocidad del vehículo');
    expect(s2.identified).toBe(true);
    expect((s2 as IdentifiedKnownSensor).definition.name).toBe('Presión del refrigerante del aire acondicionado');
    expect((s2 as IdentifiedKnownSensor).definition.odxId).toBe('IDE00193');
    expect(s3.identified).toBe(false);
    expect((s3 as UnidentifiedSensor).label).toBe('PID AB');
  });

  it('CA2: without persisted discovery returns the essential standard PIDs (not the VAG HVAC DIDs)', async () => {
    mockLoadReport.mockResolvedValue(null);

    const result = await loadIdentifiedCatalog();

    expect(result.source).toBe('fallback');
    expect(result.sensors).toHaveLength(6);
    for (const s of result.sensors) {
      expect(s.identified).toBe(true);
      expect(s.payloadLength).toBe(0);
      expect(s.sampleBytes).toEqual([]);
    }
    expect(result.sensors.map((s) => s.code)).toEqual(['0C', '05', '42', '0D', '04', '2F']);
    expect(result.sensors[0].label).toBe('PID 0C');
  });

  it('a discovery without any SUPPORTED falls back (screens never empty)', async () => {
    const report = DiscoveryReport.create('seat-ibiza-6f', '7E0', [
      DiscoveredCode.create({ kind: 'PID', id: '05', ecuAddress: '7E0', status: 'NOT_SUPPORTED' }),
      DiscoveredCode.create({ kind: 'PID', id: '06', ecuAddress: '7E0', status: 'INCONCLUSIVE' })
    ]);
    mockLoadReport.mockResolvedValue(report);

    const result = await loadIdentifiedCatalog();

    expect(result.source).toBe('fallback');
  });

  it('a repository failure falls back without throwing', async () => {
    mockLoadReport.mockRejectedValue(new Error('sqlite'));

    await expect(loadIdentifiedCatalog()).resolves.toMatchObject({ source: 'fallback' });
  });
});

describe('fallbackCatalog', () => {
  it('is synchronous and marks source fallback', () => {
    const result = fallbackCatalog();

    expect(result.source).toBe('fallback');
    expect(result.sensors).toHaveLength(6);
  });
});
