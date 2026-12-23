/** SPEC 0073 — the detail block under the one sensor detail screen (moved from the Sensores sheet). */
import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { buildExplorerItems } from '@/lib/explorer_view';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import { loadVagCandidates } from '@/infrastructure/vag_candidate_loader';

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
const mockPin = jest.fn(() => true);
const mockUnpin = jest.fn();
let mockLarge: string[] = [];
let mockSmall: string[] = [];
jest.mock('@/hooks/useLivePins', () => ({
  useLivePins: () => ({
    large: mockLarge,
    small: mockSmall,
    sizeOf: (r: string) => (mockLarge.includes(r) ? 'large' : mockSmall.includes(r) ? 'small' : undefined),
    pin: mockPin,
    unpin: mockUnpin,
    toggleSmall: jest.fn()
  })
}));
jest.mock('@/services/pedal_calibration_repository', () => ({
  loadPedalCalibrations: jest.fn(async () => ({ 'PID:49': { minSeen: 14.1, maxSeen: 72.9 } })),
  savePedalCalibrations: jest.fn(async () => undefined),
}));

import { SensorDetailInfo } from './SensorDetailInfo';
import { pinChoices } from './LivePinControl';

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
  mockPin.mockClear();
  mockUnpin.mockClear();
  mockLarge = [];
  mockSmall = [];
});

describe('SensorDetailInfo (SPEC 0073, AC5)', () => {
  it('formula, rate, normal value and pin', async () => {
    await renderInfo({ sensorRef: 'PID:0C', slot: ok('PID:0C', 812, 'rpm') });
    expect(txt('detail-formula')).toContain('(A·256+B) × 1 / 4 + 0 → rpm');
    expect(txt('detail-rate')).toContain('cada 1,0 s');
    expect(txt('detail-normal')).toContain('Por debajo de 6000 rpm. Revisar desde 6000 rpm; problema desde 7000 rpm.');
    expect(txt('detail-state')).toContain('Estado:');
    expect(screen.getByTestId('detail-pin-none').props.accessibilityState).toMatchObject({ selected: true });
    fireEvent.press(screen.getByTestId('detail-pin-large'));
    expect(mockPin).toHaveBeenCalledWith('PID:0C', 'large');
    fireEvent.press(screen.getByTestId('detail-pin-small'));
    expect(mockPin).toHaveBeenCalledWith('PID:0C', 'small');
  });

  it('explains why a code is protected and does not offer the pin', async () => {
    await renderInfo({ sensorRef: 'DID:0020', slot: undefined });
    expect(txt('detail-reason')).toMatch(/acceso de seguridad/);
    expect(screen.getByTestId('detail-pin-large').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('detail-pin-small').props.accessibilityState).toMatchObject({ disabled: false });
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

  it('PID 2F: correction, the original value and the litres (SPEC 0079 AC4)', async () => {
    mockList = [];
    const slot = { ok: true as const, dto: { did: 'PID:2F', value: 100, originalValue: 66.7, unit: '%', withinRange: true, range: [0, 100] as [number, number] }, at: 2000 };
    await renderInfo({ sensorRef: 'PID:2F', slot, companionSlot: ok('DID:14B4', 40, 'L') });
    expect(txt('detail-correction')).toContain('× 1,5 · máx. 100');
    expect(txt('detail-correction')).toContain('60 L');
    expect(txt('detail-original')).toBe('Valor original del coche: 67 %'); // catalog decimals (0) for PID 2F
    expect(txt('detail-fuel')).toBe('En litros: 40,0 L');
  });

  it('a sensor without correction shows neither block (SPEC 0079 AC4)', async () => {
    await renderInfo({ sensorRef: 'PID:0C', slot: ok('PID:0C', 812, 'rpm') });
    expect(screen.queryByTestId('detail-correction')).toBeNull();
    expect(screen.queryByTestId('detail-original')).toBeNull();
  });

  it('a large-pinned sensor shows «Grande» selected and «No» unpins it', async () => {
    mockLarge = ['PID:0C', 'PID:05', 'PID:0D'];
    await renderInfo({ sensorRef: 'PID:0C', slot: ok('PID:0C', 812, 'rpm') });
    expect(screen.getByTestId('detail-pin-large').props.accessibilityState).toMatchObject({ selected: true, disabled: false });
    fireEvent.press(screen.getByTestId('detail-pin-none'));
    expect(mockUnpin).toHaveBeenCalledWith('PID:0C');
  });

  it('pinChoices: «Grande» disabled when 3 are large (unless this one), small needs a key (SPEC 0074)', () => {
    expect(pinChoices('none', 3, true, true)[2]).toEqual({ key: 'large', label: 'Grande (máx. 3)', disabled: true });
    expect(pinChoices('large', 3, true, true)[2]).toEqual({ key: 'large', label: 'Grande', disabled: false });
    expect(pinChoices('small', 1, true, false).map((c) => c.disabled)).toEqual([false, false, true]);
    expect(pinChoices('none', 0, false, false).map((c) => c.disabled)).toEqual([false, true, true]);
  });

  describe('candidate formulas (SPEC 0085 AC6)', () => {
    const rawSlot = (did: string, rawHex: string) => ({ ok: true as const, dto: { did, value: 2, unit: '', withinRange: true, range: [0, 0] as [number, number], rawHex }, at: 2000 });
    const listOf = (id: string) =>
      buildExplorerItems([DiscoveredCode.create({ kind: 'DID', id, ecuAddress: '7E0', status: 'SUPPORTED', payloadLength: 2, sampleBytes: [1, 2] })], catalogIndex(), loadVagCandidates());

    it('probable: value labelled as unconfirmed, and no large pin', async () => {
      mockList = listOf('177D');
      await renderInfo({ sensorRef: 'DID:177D', slot: rawSlot('DID:177D', '0BB8') });
      expect(screen.getByText('Interpretación sin confirmar')).toBeTruthy();
      expect(txt('detail-candidate')).toBe('Presión de aceite: ≈ 300,0 kPa');
      expect(txt('detail-formula')).toContain('(sin confirmar)');
      expect(screen.getByTestId('detail-pin-large').props.accessibilityState).toMatchObject({ disabled: true });
    });

    it('rejected: no value', async () => {
      mockList = listOf('1004');
      await renderInfo({ sensorRef: 'DID:1004', slot: rawSlot('DID:1004', '0BB8') });
      expect(screen.queryByTestId('detail-candidate')).toBeNull();
      expect(txt('detail-formula')).toContain('Sin fórmula');
      expect(txt('sensor-detail-info')).toContain('se ha descartado');
    });
  });
});
