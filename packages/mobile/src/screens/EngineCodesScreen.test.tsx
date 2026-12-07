/** SPEC 0077 RF3 — engine code list moved from Ajustes (ports SPEC 0028 CA5/CA6/RF6). */
const mockLoadDiscoveryReport = jest.fn();
jest.mock('@/services/discovery_repository', () => ({ loadDiscoveryReport: (...a: unknown[]) => mockLoadDiscoveryReport(...a) }));
const mockCopyToClipboard = jest.fn();
jest.mock('@/services/clipboard', () => ({ copyToClipboard: (...a: unknown[]) => mockCopyToClipboard(...a) }));

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { EngineCodesScreen } from './EngineCodesScreen';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import { resetDiscoveryStoreForTests, useDiscoveryStore } from '@/store/discovery_store';

const did193 = (): DiscoveredCode => DiscoveredCode.create({ kind: 'DID', id: '0193', ecuAddress: '7E0', status: 'SUPPORTED', payloadLength: 1, sampleBytes: [0x18] });
const lockedFFFF = (): DiscoveredCode => DiscoveredCode.create({ kind: 'DID', id: 'FFFF', ecuAddress: '7E0', status: 'LOCKED', nrc: 51 });

describe('EngineCodesScreen (SPEC 0077)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetDiscoveryStoreForTests();
  });

  it('virtualized rows with code label, catalog name and status chip', async () => {
    mockLoadDiscoveryReport.mockResolvedValue(DiscoveryReport.create('seat-ibiza-6f', '7E0', [did193(), lockedFFFF()]));
    render(<EngineCodesScreen />);
    await waitFor(() => expect(screen.getByTestId('settings-result-DID-0193')).toBeTruthy());
    expect(screen.getByTestId('engine-codes').type).toBe('RCTScrollView');
    expect(mockLoadDiscoveryReport).toHaveBeenCalledWith('seat-ibiza-6f', '7E0');
    expect(screen.getByTestId('settings-result-DID-0193-label').props.children).toBe('IDE0193');
    expect(screen.getByTestId('settings-result-DID-0193-name').props.children).toBe('Presión del refrigerante del aire acondicionado');
    expect(screen.getByTestId('settings-result-DID-0193-status').props.children).toBe('Disponible');
    expect(screen.queryByTestId('settings-result-DID-FFFF-name')).toBeNull();
    expect(screen.getByTestId('settings-result-DID-FFFF-status').props.children).toBe('Protegido');
  });

  it('copies the report JSON', async () => {
    const report = DiscoveryReport.create('seat-ibiza-6f', '7E0', [did193()]);
    mockLoadDiscoveryReport.mockResolvedValue(report);
    render(<EngineCodesScreen />);
    await waitFor(() => expect(screen.getByTestId('settings-copy-button')).toBeTruthy());
    fireEvent.press(screen.getByTestId('settings-copy-button'));
    expect(mockCopyToClipboard).toHaveBeenCalledWith(JSON.stringify(report.toJSON()));
  });

  it('empty state without a report; reloads after a discovery run', async () => {
    mockLoadDiscoveryReport.mockResolvedValue(null);
    render(<EngineCodesScreen />);
    await waitFor(() => expect(screen.getByTestId('engine-codes-empty')).toBeTruthy());
    mockLoadDiscoveryReport.mockResolvedValue(DiscoveryReport.create('seat-ibiza-6f', '7E0', [did193()]));
    act(() => useDiscoveryStore.setState({ revision: 1 }));
    await waitFor(() => expect(screen.getByTestId('settings-result-DID-0193')).toBeTruthy());
  });
});
