/** SPEC 0073 — the detail block under the one sensor detail screen (moved from the Sensores sheet). */
import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { buildExplorerItems } from '@/lib/explorer_view';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';

jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logZodError: jest.fn(), logDecision: jest.fn() }));
let mockList = buildExplorerItems(
  [
    DiscoveredCode.create({ kind: 'PID', id: '0C', ecuAddress: '7E0', status: 'SUPPORTED', payloadLength: 2, sampleBytes: [1, 2] }),
    DiscoveredCode.create({ kind: 'DID', id: '0020', ecuAddress: '7E0', status: 'LOCKED', nrc: 0x33 }),
    DiscoveredCode.create({ kind: 'PID', id: '49', ecuAddress: '7E0', status: 'SUPPORTED', payloadLength: 1, sampleBytes: [0x24] }),
  ],
  catalogIndex()
);
jest.mock('@/services/explorer_catalog', () => ({ loadExplorerItems: jest.fn(async () => mockList) }));
const mockToggle = jest.fn();
let mockPinned: string[] = [];
jest.mock('@/hooks/usePinnedWidgets', () => ({ usePinnedWidgets: () => ({ pinned: mockPinned, toggle: mockToggle, ready: true }) }));
jest.mock('@/services/pedal_calibration_repository', () => ({
  loadPedalCalibrations: jest.fn(async () => ({ 'PID:49': { minSeen: 14.1, maxSeen: 72.9 } })),
  savePedalCalibrations: jest.fn(async () => undefined),
}));

import { SensorDetailInfo, pinAction } from './SensorDetailInfo';

type Node = string | { children?: Node[] };
const flatten = (n: Node): string => (typeof n === 'string' ? n : (n.children ?? []).map(flatten).join(''));
const txt = (id: string): string => flatten(screen.getByTestId(id) as unknown as Node);
const ok = (did: string, value: number, unit: string) => ({ ok: true as const, dto: { did, value, unit, withinRange: true, range: [0, 16383] as [number, number] }, at: 2000, prevAt: 1000 });

async function renderInfo(props: React.ComponentProps<typeof SensorDetailInfo>): Promise<void> {
  render(<SensorDetailInfo {...props} />);
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  mockToggle.mockClear();
  mockPinned = [];
});

describe('SensorDetailInfo (SPEC 0073, AC5)', () => {
  it('formula, rate, normal value and pin', async () => {
    await renderInfo({ sensorRef: 'PID:0C', slot: ok('PID:0C', 812, 'rpm') });
    expect(txt('detail-formula')).toContain('(A·256+B) × 1 / 4 + 0 → rpm');
    expect(txt('detail-rate')).toContain('cada 1,0 s');
    expect(txt('detail-normal')).toContain('Por debajo de 6000 rpm. Revisar desde 6000 rpm; problema desde 7000 rpm.');
    expect(txt('detail-state')).toContain('Estado:');
    expect(txt('detail-pin')).toBe('Añadir a telemetría');
    fireEvent.press(screen.getByTestId('detail-pin'));
    expect(mockToggle).toHaveBeenCalledWith('PID:0C');
  });

  it('explains why a code is protected and does not offer the pin', async () => {
    await renderInfo({ sensorRef: 'DID:0020', slot: undefined });
    expect(txt('detail-reason')).toMatch(/acceso de seguridad/);
    expect(screen.getByTestId('detail-pin').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('pedal travel line with the stored calibration', async () => {
    await renderInfo({ sensorRef: 'PID:49', slot: ok('PID:49', 43.5, '%') });
    await act(async () => {
      await Promise.resolve();
    });
    expect(txt('detail-pedal')).toBe('Pisado: 50 %');
  });

  it('fuel cross-check with the companion reading; no discovery falls back to the catalog', async () => {
    mockList = [];
    await renderInfo({ sensorRef: 'DID:14B4', slot: ok('DID:14B4', 21.4, 'L'), companionSlot: ok('DID:2206@714', 22, 'L') });
    expect(txt('detail-fuel')).toMatch(/Motor: 21,4 L/);
    expect(screen.queryByTestId('detail-state')).toBeNull();
    expect(txt('detail-formula')).not.toBe('');
  });

  it('pinAction labels', () => {
    expect(pinAction(false, 'available')).toEqual({ label: 'Sin fórmula: no se puede añadir', disabled: true });
    expect(pinAction(true, 'pinned')).toEqual({ label: 'Quitar de telemetría', disabled: false });
    expect(pinAction(true, 'limit')).toEqual({ label: 'Telemetría llena (máx. 3)', disabled: true });
  });
});
