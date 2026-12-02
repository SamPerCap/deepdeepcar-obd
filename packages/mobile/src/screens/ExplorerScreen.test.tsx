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
jest.mock('@/services/explorer_favorites_repository', () => ({
  loadExplorerFavorites: jest.fn(async () => []),
  saveExplorerFavorites: jest.fn(async () => undefined)
}));
const mockTogglePin = jest.fn();
jest.mock('@/hooks/usePinnedWidgets', () => ({ usePinnedWidgets: () => ({ pinned: [], toggle: mockTogglePin, ready: true }) }));
jest.mock('@/hooks/usePollingActive', () => ({ usePollingActive: () => true }));
jest.mock('@/store/driving_store', () => ({ useDrivingMode: () => false }));
jest.mock('@/store/device_store', () => ({
  useDeviceStore: (sel: (s: { connectionStatus: string }) => unknown) => sel({ connectionStatus: 'connected' })
}));
const mockSlots = {
  'PID:0C': { ok: true, dto: { did: 'PID:0C', value: 812, unit: 'rpm', withinRange: true, range: [0, 16383] }, at: 2000, prevAt: 1000 }
};
const mockUseReadings = jest.fn((..._a: unknown[]) => mockSlots);
jest.mock('@/hooks/useExplorerReadings', () => ({ useExplorerReadings: (...a: unknown[]) => mockUseReadings(...a) }));

import { ExplorerScreen } from './ExplorerScreen';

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

describe('ExplorerScreen', () => {
  beforeEach(() => {
    mockList = mockItems;
    mockTogglePin.mockClear();
  });

  it('muestra contadores, estados en texto y valor actual', async () => {
    await renderScreen();
    expect(txt('explorer-count-discovered')).toContain('3');
    expect(txt('explorer-count-available')).toContain('2');
    expect(txt('explorer-count-incompatible')).toContain('1');
    expect(txt('explorer-state-PID:0C')).toMatch(/Lectura válida/);
    expect(txt('explorer-state-DID:0093')).toMatch(/Descubierto, sin leer/);
    expect(txt('explorer-state-PID:5E')).toMatch(/No compatible/);
    expect(txt('explorer-value-PID:0C')).toContain('812 rpm');
  });

  it('solo sondea los códigos soportados', async () => {
    await renderScreen();
    const keys = mockUseReadings.mock.calls.at(-1)?.[0] as string[];
    expect(keys).toEqual(['PID:0C', 'DID:0093']);
  });

  it('busca y filtra', async () => {
    await renderScreen();
    fireEvent.changeText(screen.getByTestId('explorer-search'), 'pid 0c');
    expect(screen.queryByTestId('explorer-row-DID:0093')).toBeNull();
    expect(screen.getByTestId('explorer-row-PID:0C')).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('explorer-search'), '');
    fireEvent.press(screen.getByTestId('explorer-filter-oem'));
    expect(screen.queryByTestId('explorer-row-PID:0C')).toBeNull();
    expect(screen.getByTestId('explorer-row-DID:0093')).toBeTruthy();
    fireEvent.press(screen.getByTestId('explorer-filter-favorites'));
    expect(txt('explorer-no-results')).toMatch(/Aún no tienes favoritos/);
  });

  it('ficha: fórmula, frecuencia, añadir a telemetría y favorito', async () => {
    await renderScreen();
    fireEvent.press(screen.getByTestId('explorer-row-PID:0C'));
    expect(txt('explorer-detail-formula')).toContain('(A·256+B) × 1 / 4 + 0 → rpm');
    expect(txt('explorer-detail-rate')).toContain('cada 1,0 s');
    fireEvent.press(screen.getByTestId('explorer-detail-pin'));
    expect(mockTogglePin).toHaveBeenCalledWith('PID:0C');
    fireEvent.press(screen.getByTestId('explorer-detail-favorite'));
    fireEvent.press(screen.getByTestId('explorer-detail-close'));
    fireEvent.press(screen.getByTestId('explorer-filter-favorites'));
    expect(screen.getByTestId('explorer-row-PID:0C')).toBeTruthy();
    expect(screen.queryByTestId('explorer-row-DID:0093')).toBeNull();
  });

  it('sin discovery: estado vacío que lleva a Ajustes', async () => {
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
