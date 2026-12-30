/** SPEC 0073 — driving view moved out of the En vivo list, with its own polling. */
import React from 'react';
import { StyleSheet } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';

let mockPinned: string[] = [];
let mockSmall: string[] = [];
jest.mock('@/hooks/useLivePins', () => ({ useLivePins: () => ({ large: mockPinned, small: mockSmall }) }));
let mockReadings: Record<string, unknown> = {};
const mockUseLiveReadings = jest.fn((..._a: unknown[]) => mockReadings);
jest.mock('@/hooks/useLiveReadings', () => ({ useLiveReadings: (...a: unknown[]) => mockUseLiveReadings(...a) }));
let mockSensors: unknown[] = [];
jest.mock('@/hooks/useIdentifiedCatalog', () => ({ useIdentifiedCatalog: () => ({ sensors: mockSensors, source: 'discovery', ready: true }) }));
jest.mock('@/hooks/useKeepAwakeWhile', () => ({ useKeepAwakeWhile: jest.fn() }));

import { DrivingPanel } from './DrivingPanel';
import { useDrivingStore } from '@/store/driving_store';

const known = (kind: 'PID' | 'DID', code: string) => ({
  kind, code, ecuAddress: '7E0', label: `${kind} ${code}`, payloadLength: 0, sampleBytes: [], identified: true,
  definition: catalogIndex().get(`${kind}:${code}`),
});

beforeEach(() => {
  mockUseLiveReadings.mockClear();
  mockSensors = [known('PID', '0C'), known('PID', '0D'), known('PID', '05'), known('PID', '42')];
  mockPinned = [];
  mockSmall = [];
  mockReadings = {};
});

describe('DrivingPanel (SPEC 0073)', () => {
  it('without pins shows and polls the first 3 identified sensors only', () => {
    render(<DrivingPanel />);
    expect(mockUseLiveReadings.mock.calls.at(-1)![0]).toEqual(['PID:0C', 'PID:0D', 'PID:05']);
    expect(screen.getByTestId('adv-driving-PID:0C')).toBeTruthy();
  });

  it('panel and values grow but never shrink below their content (they covered the co-pilot button)', () => {
    render(<DrivingPanel />);
    for (const id of ['driving-panel', 'adv-driving-view']) {
      const style = StyleSheet.flatten(screen.getByTestId(id).props.style);
      expect(style.flexGrow).toBe(1);
      expect(style.flex).toBeUndefined();
    }
  });

  it('pins first; a gear reads as a word without the unit', () => {
    mockSensors = [known('DID', '14CB'), known('PID', '0C')];
    mockPinned = ['DID:14CB'];
    mockReadings = { 'DID:14CB': { did: 'DID:14CB', value: 2, unit: 'marcha', withinRange: true, range: [0, 255] } };
    render(<DrivingPanel />);
    const text = JSON.stringify(screen.getByTestId('adv-driving-DID:14CB-value').props.children);
    expect(text).toContain('2ª');
    expect(text).not.toContain('marcha');
  });

  it('SPEC 0088: large pins, then small pins, at most 3', () => {
    mockPinned = ['PID:42'];
    mockSmall = ['PID:05', 'PID:0D', 'PID:0C'];
    render(<DrivingPanel />);
    expect(mockUseLiveReadings.mock.calls.at(-1)![0]).toEqual(['PID:42', 'PID:05', 'PID:0D']);
  });

  it('SPEC 0088: polls although the lock stops every other screen', () => {
    useDrivingStore.setState({ driving: true });
    render(<DrivingPanel />);
    expect(mockUseLiveReadings.mock.calls.at(-1)![3]).toBe(true);
    useDrivingStore.setState({ driving: false });
  });

  it('a numeric reading keeps its decimals and unit', () => {
    mockReadings = { 'PID:0C': { did: 'PID:0C', value: 2140, unit: 'rpm', withinRange: true, range: [0, 16383] } };
    render(<DrivingPanel />);
    expect(screen.getByTestId('adv-driving-PID:0C').props.accessibilityLabel).toMatch(/2140 rpm$/);
  });
});
