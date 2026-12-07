const mockQuickRead = jest.fn();
jest.mock('@/services/home_quick_read', () => ({ quickRead: (...a: unknown[]) => mockQuickRead(...a) }));
let mockCards: unknown[] = [];
jest.mock('@/services/unit_identification_repository', () => ({ loadUnitIdentifications: jest.fn(async () => mockCards) }));
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logZodError: jest.fn(), logDecision: jest.fn() }));

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { CarSummary } from './CarSummary';
import { useHealthReportStore } from '@/store/health_report_store';
import { useDeviceStore } from '@/store/device_store';
import { resetDiscoveryStoreForTests } from '@/store/discovery_store';
import type { DtcReport } from '@/application/services/dtc_service';

const VIN = 'VSSZZZ6JZHR000001';

async function renderSummary(canStart = true, onSelect = jest.fn()): Promise<jest.Mock> {
  render(<CarSummary canStart={canStart} onSelect={onSelect} />);
  await act(async () => {
    await Promise.resolve();
  });
  return onSelect;
}

describe('CarSummary (SPEC 0075 RF2)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCards = [];
    resetDiscoveryStoreForTests();
    useHealthReportStore.getState().reset();
    useDeviceStore.setState({ connectionStatus: 'connected' });
  });

  it('compact vehicle card from the VIN and the fault state of the stored read', async () => {
    const dtc: DtcReport = {
      dtcs: [{ code: 'P0301', system: 'P', generic: true, description: 'x', severity: 'high', known: true, status: 'stored' }],
      freezeFrame: null,
      errors: []
    };
    useHealthReportStore.setState({ vin: VIN, dtc, milOn: true });
    await renderSummary();
    expect(screen.getByTestId('vehicle-info-card')).toBeTruthy();
    expect(screen.getByTestId('vehicle-platform').props.children).toContain('según VIN');
    expect(screen.getByTestId('car-summary-faults-state').props.children).toContain('Problema · 1 avería confirmada');
  });

  it('unread state and the units line without discovery', async () => {
    await renderSummary();
    expect(screen.getByTestId('car-summary-faults-state').props.children).toContain('No disponible');
    expect(screen.getByTestId('car-summary-units-text').props.children).toBe('Detecta los sensores para ver las centralitas');
  });

  it('counts the units found', async () => {
    mockCards = [{ ecuAddress: '7E0', readAt: 1 }, { ecuAddress: '714', readAt: 1 }];
    await renderSummary();
    expect(screen.getByTestId('car-summary-units-text').props.children).toBe('Centralitas: 2 encontradas');
  });

  it('«Leer averías» runs the quick read; disabled when it cannot start', async () => {
    mockQuickRead.mockResolvedValue({});
    await renderSummary(true);
    fireEvent.press(screen.getByTestId('car-summary-read'));
    expect(mockQuickRead).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByTestId('car-summary-read').props.accessibilityState).toMatchObject({ disabled: false, busy: false }));
  });

  it('disabled when not allowed to start (disconnected or driving)', async () => {
    await renderSummary(false);
    expect(screen.getByTestId('car-summary-read').props.accessibilityState).toMatchObject({ disabled: true });
    fireEvent.press(screen.getByTestId('car-summary-read'));
    expect(mockQuickRead).not.toHaveBeenCalled();
  });

  it('shows the humanized error of a failed read', async () => {
    mockQuickRead.mockRejectedValue(new Error('timeout'));
    await renderSummary(true);
    fireEvent.press(screen.getByTestId('car-summary-read'));
    await waitFor(() => expect(screen.getByTestId('car-summary-error')).toBeTruthy());
  });

  it('fault row, check and units line select their segment', async () => {
    const onSelect = await renderSummary();
    fireEvent.press(screen.getByTestId('car-summary-faults'));
    fireEvent.press(screen.getByTestId('car-summary-check'));
    fireEvent.press(screen.getByTestId('car-summary-units'));
    expect(onSelect.mock.calls).toEqual([['faults'], ['health'], ['units']]);
  });
});
