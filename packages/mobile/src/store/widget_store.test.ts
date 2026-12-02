/**
 * SPEC 0026 (§7.2) — widget_store.ts: pure Zustand state for pinned widget
 * DIDs (MAX_WIDGETS cap on pin; unpin always allowed). No SQLite here — that
 * is usePinnedWidgets/widget_repository's job (SRP, contract §7).
 *
 * NOTE (judgment call — flag for Review): the contract's §7.2 only specifies
 * the `WidgetStoreState` interface, not the exported hook's name. This test
 * assumes `useWidgetStore`, mirroring the project's existing convention
 * (`device_store.ts` -> `useDeviceStore`) and the file name `widget_store.ts`.
 * Verify against Dev's actual export.
 */
import { useWidgetStore } from './widget_store';
import { DEFAULT_PINNED } from '@/lib/sensor_display_catalog';

describe('useWidgetStore (SPEC 0026 §7.2)', () => {
  afterEach(() => {
    useWidgetStore.setState({ pinned: [...DEFAULT_PINNED] });
  });

  it('initializes with DEFAULT_PINNED', () => {
    expect(useWidgetStore.getState().pinned).toEqual([...DEFAULT_PINNED]);
  });

  it('setPinned replaces the pinned list wholesale', () => {
    useWidgetStore.getState().setPinned(['IDE00193']);
    expect(useWidgetStore.getState().pinned).toEqual(['IDE00193']);
  });

  it('togglePin removes an already-pinned DID', () => {
    useWidgetStore.setState({ pinned: ['IDE00193', 'IDE00201'] });
    useWidgetStore.getState().togglePin('IDE00193');
    expect(useWidgetStore.getState().pinned).toEqual(['IDE00201']);
  });

  it('togglePin adds an unpinned DID at the end when under MAX_WIDGETS', () => {
    useWidgetStore.setState({ pinned: ['IDE00193'] });
    useWidgetStore.getState().togglePin('IDE00201');
    expect(useWidgetStore.getState().pinned).toEqual(['IDE00193', 'IDE00201']);
  });

  it('togglePin is a no-op when MAX_WIDGETS is already reached and the DID is not pinned', () => {
    useWidgetStore.setState({ pinned: ['IDE00193', 'IDE00201', 'X'] });
    useWidgetStore.getState().togglePin('IDE00202');
    expect(useWidgetStore.getState().pinned).toEqual(['IDE00193', 'IDE00201', 'X']);
  });

  it('unpin is always allowed even when at MAX_WIDGETS', () => {
    useWidgetStore.setState({ pinned: ['IDE00193', 'IDE00201', 'IDE00202'] });
    useWidgetStore.getState().togglePin('IDE00201');
    expect(useWidgetStore.getState().pinned).toEqual(['IDE00193', 'IDE00202']);
  });
});
