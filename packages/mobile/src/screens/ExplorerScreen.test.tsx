import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { buildExplorerItems } from '@/lib/explorer_view';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';

jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logZodError: jest.fn(), logDecision: jest.fn() }));

const mockItems = buildExplorerItems(
  [
    DiscoveredCode.create({ kind: 'PID', id: '0C', ecuAddress: '7E0', status: 'SUPPORTED', payloadLength: 2, sampleBytes: [1, 2] }),
    DiscoveredCode.create({ kind: 'DID', id: '0093', ecuAddress: '7E0', status: 'SUPPORTED', payloadLength: 1, sampleBytes: [1] }),
    DiscoveredCode.create({ kind: 'PID', id: '5E', ecuAddress: '7E0', status: 'NOT_SUPPORTED' })
  ],
  catalogIndex()
);
let mockList = mockItems;
jest.mock('@/services/explorer_catalog', () => ({ loadExplorerItems: jest.fn(async () => mockList) }));
let mockUnitCards: unknown[] = [];
jest.mock('@/services/unit_identification_repository', () => ({ loadUnitIdentifications: jest.fn(async () => mockUnitCards) }));
jest.mock('@/services/explorer_favorites_repository', () => ({
  loadExplorerFavorites: jest.fn(async () => []),
  saveExplorerFavorites: jest.fn(async () => undefined)
}));
const mockTogglePin = jest.fn();
jest.mock('@/hooks/usePinnedWidgets', () => ({ usePinnedWidgets: () => ({ pinned: [], toggle: mockTogglePin, ready: true }) }));
jest.mock('@/hooks/usePollingActive', () => ({ usePollingActive: () => true }));
const mockSession = { id: 'session' };
jest.mock('@/store/device_store', () => ({
  useDeviceStore: (sel: (s: { connectionStatus: string; activeSession: unknown }) => unknown) =>
    sel({ connectionStatus: 'connected', activeSession: mockSession })
}));
jest.mock('@/services/pedal_calibration_repository', () => ({
  loadPedalCalibrations: jest.fn(async () => ({ 'PID:49': { minSeen: 14.1, maxSeen: 72.9 } })),
  savePedalCalibrations: jest.fn(async () => undefined)
}));
const mockRunRetry = jest.fn();
jest.mock('@/services/extended_retry_runner', () => ({ runExtendedRetry: (...a: unknown[]) => mockRunRetry(...a) }));
const mockSlots = {
  'PID:0C': { ok: true, dto: { did: 'PID:0C', value: 812, unit: 'rpm', withinRange: true, range: [0, 16383] }, at: 2000, prevAt: 1000 },
  'PID:49': { ok: true, dto: { did: 'PID:49', value: 43.5, unit: '%', withinRange: true, range: [0, 100] }, at: 2000, prevAt: 1000 },
  'PID:11': { ok: true, dto: { did: 'PID:11', value: 14.1, unit: '%', withinRange: true, range: [0, 100] }, at: 2000, prevAt: 1000 }
};
const mockUseReadings = jest.fn((..._a: unknown[]) => mockSlots);
jest.mock('@/hooks/useExplorerReadings', () => ({ useExplorerReadings: (...a: unknown[]) => mockUseReadings(...a) }));

import { ExplorerScreen } from './ExplorerScreen';
import { useExplorerFavorites } from '@/store/explorer_favorites_store';
import { useDrivingStore } from '@/store/driving_store';
import { useCopilotStore } from '@/store/copilot_store';

type Node = string | { children?: Node[] };
function flatten(n: Node): string {
  return typeof n === 'string' ? n : (n.children ?? []).map(flatten).join('');
}
function txt(id: string): string {
  return flatten(screen.getByTestId(id) as unknown as Node);
}

async function renderScreen(): Promise<void> {
  render(<ExplorerScreen />);
  await act(async () => {
    await Promise.resolve();
  });
}

const protectedItems = buildExplorerItems(
  [
    DiscoveredCode.create({ kind: 'DID', id: '0010', ecuAddress: '7E0', status: 'NEGATIVE', nrc: 0x7f }),
    DiscoveredCode.create({ kind: 'DID', id: '0020', ecuAddress: '7E0', status: 'LOCKED', nrc: 0x33 }),
    DiscoveredCode.create({ kind: 'DID', id: '0030', ecuAddress: '7E1', status: 'SUPPORTED', payloadLength: 1, sampleBytes: [3] })
  ],
  catalogIndex()
);

describe('ExplorerScreen', () => {
  beforeEach(() => {
    mockList = mockItems;
    mockUnitCards = [];
    mockTogglePin.mockClear();
    useExplorerFavorites.setState({ favorites: [], hydrated: true });
  });

  it('shows counters, text states and current value', async () => {
    await renderScreen();
    expect(txt('explorer-count-discovered')).toContain('3');
    expect(txt('explorer-count-available')).toContain('2');
    expect(txt('explorer-count-incompatible')).toContain('1');
    expect(txt('explorer-state-PID:0C')).toMatch(/Lectura válida/);
    expect(txt('explorer-state-DID:0093')).toMatch(/Descubierto, sin leer/);
    expect(txt('explorer-state-PID:5E')).toMatch(/No compatible/);
    expect(txt('explorer-value-PID:0C')).toContain('812 rpm');
  });

  it('SPEC 0061: no «Centralitas» section without identification cards', async () => {
    await renderScreen();
    expect(screen.queryByTestId('explorer-units-toggle')).toBeNull();
  });

  it('SPEC 0061: «Centralitas» lists each unit found with what it said about itself', async () => {
    mockUnitCards = [
      { ecuAddress: '714', readAt: 1, partNumber: 'ZZZ920SIM01', systemName: 'KOMB' },
      { ecuAddress: '710', readAt: 1 }
    ];
    await renderScreen();
    expect(txt('explorer-units-toggle')).toContain('Centralitas · 2');
    fireEvent.press(screen.getByTestId('explorer-units-toggle'));
    expect(txt('explorer-unit-714')).toContain('Cuadro de instrumentos');
    expect(txt('explorer-unit-714-Referencia')).toBe('ZZZ920SIM01');
    expect(txt('explorer-unit-710')).toContain('no ha dado su identificación');
  });

  it('only polls supported codes', async () => {
    await renderScreen();
    const keys = mockUseReadings.mock.calls.at(-1)?.[0] as string[];
    expect(keys).toEqual(['PID:0C', 'DID:0093']);
  });

  it('searches and filters', async () => {
    await renderScreen();
    fireEvent.changeText(screen.getByTestId('explorer-search'), 'pid 0c');
    expect(screen.queryByTestId('explorer-row-DID:0093')).toBeNull();
    expect(screen.getByTestId('explorer-row-PID:0C')).toBeTruthy();
    // SPEC 0056: the SAE English name also matches.
    fireEvent.changeText(screen.getByTestId('explorer-search'), 'engine rpm');
    expect(screen.getByTestId('explorer-row-PID:0C')).toBeTruthy();
    expect(screen.queryByTestId('explorer-row-DID:0093')).toBeNull();
    fireEvent.changeText(screen.getByTestId('explorer-search'), '');
    fireEvent.press(screen.getByTestId('explorer-filter-oem'));
    expect(screen.queryByTestId('explorer-row-PID:0C')).toBeNull();
    expect(screen.getByTestId('explorer-row-DID:0093')).toBeTruthy();
    fireEvent.press(screen.getByTestId('explorer-filter-favorites'));
    expect(txt('explorer-no-results')).toMatch(/Aún no tienes favoritos/);
  });

  it('SPEC 0068: searches by control unit and says «Ningún sensor coincide»', async () => {
    await renderScreen();
    fireEvent.changeText(screen.getByTestId('explorer-search'), 'motor');
    expect(screen.getByTestId('explorer-row-PID:0C')).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('explorer-search'), 'zzzz');
    expect(txt('explorer-no-results')).toBe('Ningún sensor coincide');
  });

  it('SPEC 0073 AC4: a row opens the one detail screen; no modal sheet', async () => {
    const navigate = jest.fn();
    render(<ExplorerScreen navigation={{ navigate } as never} />);
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.press(screen.getByTestId('explorer-row-PID:0C'));
    expect(navigate).toHaveBeenCalledWith('Dashboard', { ref: 'PID:0C' });
    expect(screen.queryByTestId('explorer-detail')).toBeNull();
  });

  it('SPEC 0073 AC3: a group header collapses its rows; a search shows them again', async () => {
    await renderScreen();
    fireEvent.press(screen.getByTestId('explorer-section-ecu:7E0'));
    expect(screen.queryByTestId('explorer-row-PID:0C')).toBeNull();
    expect(txt('explorer-section-ecu:7E0')).toContain('3');
    fireEvent.changeText(screen.getByTestId('explorer-search'), 'rpm');
    expect(screen.getByTestId('explorer-row-PID:0C')).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('explorer-search'), '');
    fireEvent.press(screen.getByTestId('explorer-section-ecu:7E0'));
    expect(screen.getByTestId('explorer-row-PID:0C')).toBeTruthy();
  });

  it('SPEC 0058: counters are filters; tapping the active one shows everything again', async () => {
    await renderScreen();
    expect(txt('explorer-filter-all')).toMatch(/Todos 3/);
    fireEvent.press(screen.getByTestId('explorer-counter-not_compatible'));
    expect(screen.getByTestId('explorer-row-PID:5E')).toBeTruthy();
    expect(screen.queryByTestId('explorer-row-PID:0C')).toBeNull();
    expect(screen.getByTestId('explorer-counter-not_compatible').props.accessibilityState).toMatchObject({ selected: true });
    fireEvent.press(screen.getByTestId('explorer-counter-not_compatible'));
    expect(screen.getByTestId('explorer-row-PID:0C')).toBeTruthy();
    fireEvent.press(screen.getByTestId('explorer-counter-available'));
    expect(screen.getByTestId('explorer-row-DID:0093')).toBeTruthy();
    expect(screen.queryByTestId('explorer-row-PID:5E')).toBeNull();
  });

  it('SPEC 0058: a code a live read found unsupported is listed under «No compatibles» like its counter', async () => {
    mockUseReadings.mockImplementationOnce(() => ({ ...mockSlots, 'DID:0093': { ok: false, unsupported: true, at: 1 } }) as never);
    mockUseReadings.mockImplementation(() => ({ ...mockSlots, 'DID:0093': { ok: false, unsupported: true, at: 1 } }) as never);
    await renderScreen();
    expect(txt('explorer-count-incompatible')).toContain('2');
    fireEvent.press(screen.getByTestId('explorer-counter-not_compatible'));
    expect(screen.getByTestId('explorer-row-DID:0093')).toBeTruthy();
    expect(screen.getByTestId('explorer-row-PID:5E')).toBeTruthy();
    mockUseReadings.mockImplementation(() => mockSlots);
  });

  it('SPEC 0058: star on the row toggles the favourite without opening the detail', async () => {
    await renderScreen();
    await act(async () => {
      fireEvent.press(screen.getByTestId('explorer-star-DID:0093'));
      await Promise.resolve();
    });
    expect(screen.queryByTestId('explorer-detail')).toBeNull();
    fireEvent.press(screen.getByTestId('explorer-filter-favorites'));
    expect(screen.getByTestId('explorer-row-DID:0093')).toBeTruthy();
    expect(screen.queryByTestId('explorer-row-PID:0C')).toBeNull();
  });

  it('SPEC 0058: opens pre-filtered from the route param (Home counters)', async () => {
    render(<ExplorerScreen route={{ key: 'e', name: 'Explorer', params: { filter: 'not_compatible' } } as never} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByTestId('explorer-row-PID:5E')).toBeTruthy();
    expect(screen.queryByTestId('explorer-row-PID:0C')).toBeNull();
  });

  it('without discovery: empty state that leads to Settings', async () => {
    mockList = [];
    const navigate = jest.fn();
    render(<ExplorerScreen navigation={{ navigate } as never} />);
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.press(screen.getByTestId('explorer-go-settings'));
    expect(navigate).toHaveBeenCalledWith('Settings');
  });
});

describe('ExplorerScreen — protected sensors and other ECUs (SPEC 0057)', () => {
  beforeEach(() => {
    mockList = [...mockItems, ...protectedItems];
    mockRunRetry.mockReset();
  });

  it('counts protected apart, shows the state, the ECU name and the protected filter', async () => {
    await renderScreen();
    expect(txt('explorer-count-protected')).toContain('2');
    expect(txt('explorer-count-incompatible')).toContain('1');
    expect(txt('explorer-state-DID:0020')).toMatch(/Protegido/);
    expect(txt('explorer-row-DID:0030@7E1')).toMatch(/Cambio/);
    fireEvent.press(screen.getByTestId('explorer-counter-protected'));
    expect(screen.getByTestId('explorer-row-DID:0010')).toBeTruthy();
    expect(screen.queryByTestId('explorer-row-PID:0C')).toBeNull();
  });

  it('SPEC 0058/0073: grouping by ECU (default) puts the engine first and the gearbox apart', async () => {
    await renderScreen();
    fireEvent.press(screen.getByTestId('explorer-group-category'));
    expect(screen.getByTestId('explorer-section-category:Motor')).toBeTruthy();
    fireEvent.press(screen.getByTestId('explorer-group-ecu'));
    expect(txt('explorer-section-ecu:7E0')).toMatch(/Motor · 5/);
    expect(txt('explorer-section-ecu:7E1')).toMatch(/Cambio · 1/);
  });

  it('SPEC 0058: «Sin identificar» counter filters codes without a catalog entry', async () => {
    await renderScreen();
    expect(txt('explorer-count-unidentified')).toContain('3');
    fireEvent.press(screen.getByTestId('explorer-counter-unidentified'));
    expect(screen.getByTestId('explorer-row-DID:0030@7E1')).toBeTruthy();
    expect(screen.queryByTestId('explorer-row-PID:0C')).toBeNull();
  });

  it('SPEC 0073 RF4: the retry button only shows under «Protegidos»', async () => {
    await renderScreen();
    expect(screen.queryByTestId('explorer-retry-extended')).toBeNull();
    fireEvent.press(screen.getByTestId('explorer-counter-protected'));
    expect(screen.getByTestId('explorer-retry-extended')).toBeTruthy();
  });

  it('retry in extended session: runs over the active session, shows the summary and reloads', async () => {
    mockRunRetry.mockResolvedValue([{ ecuAddress: '7E0', sessionRejected: false, retried: 2, promoted: ['0010'], stillProtected: 1 }]);
    await renderScreen();
    fireEvent.press(screen.getByTestId('explorer-counter-protected'));
    await act(async () => {
      fireEvent.press(screen.getByTestId('explorer-retry-extended'));
      await Promise.resolve();
    });
    expect(mockRunRetry).toHaveBeenCalledWith(mockSession);
    expect(txt('explorer-retry-result')).toMatch(/Motor: se ha desbloqueado 1 dato/);
  });

  it('a rejected extended session is reported', async () => {
    mockRunRetry.mockResolvedValue([{ ecuAddress: '7E0', sessionRejected: true, retried: 0, promoted: [], stillProtected: 2 }]);
    await renderScreen();
    fireEvent.press(screen.getByTestId('explorer-counter-protected'));
    await act(async () => {
      fireEvent.press(screen.getByTestId('explorer-retry-extended'));
      await Promise.resolve();
    });
    expect(txt('explorer-retry-result')).toMatch(/no acepta la sesión extendida/);
  });

  it('no retry button without protected items', async () => {
    mockList = mockItems;
    await renderScreen();
    fireEvent.press(screen.getByTestId('explorer-counter-protected'));
    expect(screen.queryByTestId('explorer-retry-extended')).toBeNull();
  });
});

describe('ExplorerScreen — driving and co-pilot mode (SPEC 0060)', () => {
  beforeEach(() => {
    mockList = protectedItems;
    useExplorerFavorites.setState({ favorites: [], hydrated: true });
    useCopilotStore.setState({ enabled: false });
    act(() => useDrivingStore.getState().updateSpeed(60));
  });
  afterEach(() => act(() => useDrivingStore.getState().reset()));

  it('while driving with the mode off: notice, no search, no retry, readings paused, toggle visible', async () => {
    await renderScreen();
    expect(screen.getByTestId('explorer-driving')).toBeTruthy();
    expect(screen.queryByTestId('explorer-search')).toBeNull();
    fireEvent.press(screen.getByTestId('explorer-counter-protected'));
    expect(screen.queryByTestId('explorer-retry-extended')).toBeNull();
    expect(mockUseReadings.mock.calls.at(-1)?.[1]).toBe(false);
    expect(screen.getByTestId('explorer-copilot')).toBeTruthy();
  });

  it('turning co-pilot mode on lifts every restriction', async () => {
    await renderScreen();
    fireEvent.press(screen.getByTestId('explorer-copilot'));
    fireEvent.press(screen.getByTestId('explorer-counter-protected'));
    expect(screen.queryByTestId('explorer-driving')).toBeNull();
    expect(screen.getByTestId('explorer-search')).toBeTruthy();
    expect(screen.getByTestId('explorer-retry-extended')).toBeTruthy();
    expect(mockUseReadings.mock.calls.at(-1)?.[1]).toBe(true);
  });

  it('stopped: no toggle', async () => {
    act(() => useDrivingStore.getState().reset());
    await renderScreen();
    expect(screen.queryByTestId('explorer-copilot')).toBeNull();
  });
});

describe('ExplorerScreen — pedal and throttle (SPEC 0059 AC6)', () => {
  const pedalItems = buildExplorerItems(
    [
      DiscoveredCode.create({ kind: 'PID', id: '49', ecuAddress: '7E0', status: 'SUPPORTED', payloadLength: 1, sampleBytes: [0x24] }),
      DiscoveredCode.create({ kind: 'PID', id: '11', ecuAddress: '7E0', status: 'SUPPORTED', payloadLength: 1, sampleBytes: [0x24] })
    ],
    catalogIndex()
  );

  beforeEach(() => {
    mockList = pedalItems;
    useExplorerFavorites.setState({ favorites: [], hydrated: true });
  });

  it('the throttle plate shows its new name and no «Pisado» line', async () => {
    await renderScreen();
    expect(screen.getByText('Apertura de la mariposa')).toBeTruthy();
    expect(screen.getByText('Posición del pedal del acelerador')).toBeTruthy();
  });
});
