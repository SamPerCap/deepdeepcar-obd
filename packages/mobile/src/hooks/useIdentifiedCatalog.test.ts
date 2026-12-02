/**
 * SPEC 0034 (contract §8.2) — useIdentifiedCatalog.ts: hidratación única con
 * fallback VAG síncrono como estado inicial (CA2). `loadIdentifiedCatalog` se
 * mockea; `fallbackCatalog` se conserva real vía requireActual (es pura, no
 * toca SQLite) porque el hook la usa para el estado inicial.
 */
const mockLoadCatalog = jest.fn();
jest.mock('@/services/identified_catalog', () => {
  const actual = jest.requireActual('@/services/identified_catalog');
  return { ...actual, loadIdentifiedCatalog: () => mockLoadCatalog() };
});

import { renderHook, waitFor } from '@testing-library/react-native';
import { useIdentifiedCatalog } from './useIdentifiedCatalog';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import type { IdentifiedKnownSensor } from '@/lib/identify_codes';
import type { CodeKind } from '@/core/value_objects/discovered_code';

function identifiedFixture(kind: CodeKind, code: string): IdentifiedKnownSensor {
  const definition = catalogIndex().get(`${kind}:${code}`);
  if (!definition) throw new Error(`fixture: ${kind}:${code} no está en el catálogo 0032`);
  return {
    kind,
    code,
    ecuAddress: '7E0',
    label: kind === 'PID' ? `PID ${code}` : `IDE${code}`,
    payloadLength: 0,
    sampleBytes: [],
    identified: true,
    definition
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useIdentifiedCatalog (SPEC 0034 RF1)', () => {
  it('expone el fallback VAG síncronamente antes de hidratar (CA2)', () => {
    mockLoadCatalog.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useIdentifiedCatalog());

    expect(result.current.ready).toBe(false);
    expect(result.current.source).toBe('fallback');
    expect(result.current.sensors).toHaveLength(3);
  });

  it('hidrata con el resultado del servicio y marca ready', async () => {
    mockLoadCatalog.mockResolvedValue({ sensors: [identifiedFixture('PID', '0C')], source: 'discovery' });

    const { result } = renderHook(() => useIdentifiedCatalog());
    await waitFor(() => expect(result.current.ready).toBe(true));

    expect(result.current.source).toBe('discovery');
    expect(result.current.sensors[0].code).toBe('0C');
  });

  it('conserva el fallback y marca ready si la carga falla', async () => {
    mockLoadCatalog.mockRejectedValue(new Error('boom'));

    const { result } = renderHook(() => useIdentifiedCatalog());
    await waitFor(() => expect(result.current.ready).toBe(true));

    expect(result.current.source).toBe('fallback');
    expect(result.current.sensors).toHaveLength(3);
  });

  it('hidrata exactamente una vez aunque re-renderice', async () => {
    mockLoadCatalog.mockResolvedValue({ sensors: [], source: 'discovery' });

    const { result, rerender } = renderHook(() => useIdentifiedCatalog());
    await waitFor(() => expect(result.current.ready).toBe(true));
    rerender(undefined);

    expect(mockLoadCatalog).toHaveBeenCalledTimes(1);
  });
});
