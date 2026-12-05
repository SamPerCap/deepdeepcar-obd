/**
 * SPEC 0034 (contract §8.2) — useIdentifiedCatalog.ts: single hydration with
 * synchronous VAG fallback as the initial state (CA2). `loadIdentifiedCatalog` is
 * mocked; `fallbackCatalog` is kept real via requireActual (it is pure, it does not
 * touch SQLite) because the hook uses it for the initial state.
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
  if (!definition) throw new Error(`fixture: ${kind}:${code} is not in catalog 0032`);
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
  it('exposes the essential-PID fallback synchronously before hydrating (CA2)', () => {
    mockLoadCatalog.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useIdentifiedCatalog());

    expect(result.current.ready).toBe(false);
    expect(result.current.source).toBe('fallback');
    expect(result.current.sensors).toHaveLength(6);
  });

  it('hydrates with the service result and marks ready', async () => {
    mockLoadCatalog.mockResolvedValue({ sensors: [identifiedFixture('PID', '0C')], source: 'discovery' });

    const { result } = renderHook(() => useIdentifiedCatalog());
    await waitFor(() => expect(result.current.ready).toBe(true));

    expect(result.current.source).toBe('discovery');
    expect(result.current.sensors[0].code).toBe('0C');
  });

  it('keeps the fallback and marks ready if loading fails', async () => {
    mockLoadCatalog.mockRejectedValue(new Error('boom'));

    const { result } = renderHook(() => useIdentifiedCatalog());
    await waitFor(() => expect(result.current.ready).toBe(true));

    expect(result.current.source).toBe('fallback');
    expect(result.current.sensors).toHaveLength(6);
  });

  it('hydrates exactly once even when re-rendering', async () => {
    mockLoadCatalog.mockResolvedValue({ sensors: [], source: 'discovery' });

    const { result, rerender } = renderHook(() => useIdentifiedCatalog());
    await waitFor(() => expect(result.current.ready).toBe(true));
    rerender(undefined);

    expect(mockLoadCatalog).toHaveBeenCalledTimes(1);
  });
});
