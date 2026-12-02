/**
 * SPEC 0026 (§7.3) — usePinnedWidgets.ts: bridges widget_store (reactive,
 * cross-screen) with widget_repository (SQLite persistence). Hydrates the
 * store from disk once on mount; toggle() updates the store AND persists
 * (write-through) so Home/TelemetryAdvanced share state without a reload
 * (CA8) while surviving remounts (CA5, covered at the repository level).
 *
 * widget_repository is mocked (its own round-trip is covered by
 * widget_repository.test.ts); widget_store is the REAL store, so this test
 * also exercises the "shared across consumers" property directly.
 */
import { renderHook, waitFor, act } from '@testing-library/react-native';
import { useWidgetStore } from '@/store/widget_store';
import { DEFAULT_PINNED } from '@/lib/sensor_display_catalog';

const mockLoadPinnedWidgets = jest.fn();
const mockSavePinnedWidgets = jest.fn();
jest.mock('@/services/widget_repository', () => ({
  loadPinnedWidgets: (...a: unknown[]) => mockLoadPinnedWidgets(...a),
  savePinnedWidgets: (...a: unknown[]) => mockSavePinnedWidgets(...a)
}));

import { usePinnedWidgets } from './usePinnedWidgets';

describe('usePinnedWidgets (SPEC 0026 §7.3)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockLoadPinnedWidgets.mockResolvedValue([...DEFAULT_PINNED]);
    mockSavePinnedWidgets.mockResolvedValue(undefined);
    useWidgetStore.setState({ pinned: [...DEFAULT_PINNED] });
  });

  it('hydrates the store from SQLite on mount and flips ready to true', async () => {
    mockLoadPinnedWidgets.mockResolvedValue(['IDE00201']);

    const { result } = renderHook(() => usePinnedWidgets());

    await waitFor(() => {
      expect(result.current.ready).toBe(true);
    });
    expect(mockLoadPinnedWidgets).toHaveBeenCalledTimes(1);
    expect(result.current.pinned).toEqual(['IDE00201']);
  });

  it('toggle() updates the shared store and persists via savePinnedWidgets (write-through, CA8)', async () => {
    const { result } = renderHook(() => usePinnedWidgets());
    await waitFor(() => expect(result.current.ready).toBe(true));

    // SPEC 0034: DEFAULT_PINNED ya no contiene 'IDE00193' (refs canónicas), así que
    // se fija un estado bajo el cap con el pin presente para ejercitar el camino de unpin
    // de verdad (no el no-op de límite alcanzado).
    act(() => {
      useWidgetStore.setState({ pinned: ['IDE00193', 'DID:0001'] });
    });

    act(() => {
      result.current.toggle('IDE00193'); // pinned in the seeded state -> unpin
    });

    await waitFor(() => {
      expect(mockSavePinnedWidgets).toHaveBeenCalled();
    });
    expect(useWidgetStore.getState().pinned).not.toContain('IDE00193');
  });

  it('reflects a pin change made from another consumer of the same store (CA8)', async () => {
    const { result } = renderHook(() => usePinnedWidgets());
    await waitFor(() => expect(result.current.ready).toBe(true));

    act(() => {
      useWidgetStore.getState().setPinned(['IDE00202']);
    });

    expect(result.current.pinned).toEqual(['IDE00202']);
  });

  it('degrades to store-only (no throw) when loadPinnedWidgets rejects', async () => {
    mockLoadPinnedWidgets.mockRejectedValue(new Error('SQLite unavailable'));

    const { result } = renderHook(() => usePinnedWidgets());

    await waitFor(() => {
      expect(result.current.ready).toBe(true);
    });
  });
});
