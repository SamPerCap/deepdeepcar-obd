let mockCards: unknown[] = [];
const mockLoadCards = jest.fn(async () => mockCards);
jest.mock('@/services/unit_identification_repository', () => ({ loadUnitIdentifications: () => mockLoadCards() }));
jest.mock('@/services/discovery_repository', () => ({ loadDiscoveryReport: async () => null, loadDiscoveryReports: async () => [] }));

import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { CarUnits } from './CarUnits';
import { useHealthReportStore } from '@/store/health_report_store';
import { resetDiscoveryStoreForTests, useDiscoveryStore } from '@/store/discovery_store';
import type { DtcReport } from '@/application/services/dtc_service';

const flush = async (): Promise<void> => {
  await act(async () => {
    await Promise.resolve();
  });
};

describe('CarUnits (SPEC 0075 RF4)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetDiscoveryStoreForTests();
    useHealthReportStore.getState().reset();
    mockCards = [{ ecuAddress: '714', readAt: 1 }, { ecuAddress: '7E0', readAt: 1 }, { ecuAddress: '746', readAt: 1 }];
  });

  it('discovery card on top, rows engine first with the fault word of each unit', async () => {
    const dtc: DtcReport = {
      dtcs: [{ code: 'B1234', system: 'B', generic: false, description: 'x', severity: 'unknown', known: false, status: 'stored', ecu: '714', source: 'uds', unitName: 'Cuadro' }],
      freezeFrame: null,
      errors: [],
      units: [
        { ecu: '7E0', unitName: 'Motor', outcome: 'ok', dtcs: [] },
        { ecu: '714', unitName: 'Cuadro', outcome: 'ok', dtcs: [] }
      ]
    };
    useHealthReportStore.setState({ dtc });
    render(<CarUnits onOpenUnit={jest.fn()} />);
    await flush();
    expect(screen.getByTestId('discovery-button')).toBeTruthy();
    const ids = screen.getAllByTestId(/^car-unit-[0-9A-F]+$/).map((n) => n.props.testID);
    expect(ids).toEqual(['car-unit-7E0', 'car-unit-714', 'car-unit-746']);
    expect(screen.getByTestId('car-unit-7E0-faults').props.children).toBe('sin averías');
    expect(screen.getByTestId('car-unit-714-faults').props.children).toBe('1 avería');
    expect(screen.getByTestId('car-unit-746-faults').props.children).toBe('sin leer');
  });

  it('SPEC 0077: «Avanzado» holds the DID sweep, collapsed unless advancedOpen', async () => {
    const first = render(<CarUnits onOpenUnit={jest.fn()} />);
    await flush();
    expect(screen.queryByTestId('car-units-advanced')).toBeNull();
    fireEvent.press(screen.getByTestId('car-units-advanced-toggle'));
    expect(screen.getByTestId('car-units-advanced')).toBeTruthy();
    first.unmount();
    render(<CarUnits onOpenUnit={jest.fn()} advancedOpen />);
    await flush();
    expect(screen.getByTestId('car-units-advanced')).toBeTruthy();
  });

  it('a row opens the unit detail', async () => {
    const onOpen = jest.fn();
    render(<CarUnits onOpenUnit={onOpen} />);
    await flush();
    fireEvent.press(screen.getByTestId('car-unit-714'));
    expect(onOpen).toHaveBeenCalledWith('714');
  });

  it('empty state without discovery; reloads after a discovery run', async () => {
    mockCards = [];
    render(<CarUnits onOpenUnit={jest.fn()} />);
    await flush();
    expect(screen.getByTestId('car-units-empty')).toBeTruthy();
    mockCards = [{ ecuAddress: '7E0', readAt: 1 }];
    act(() => useDiscoveryStore.setState({ revision: 1 }));
    await flush();
    expect(screen.getByTestId('car-unit-7E0')).toBeTruthy();
  });
});
