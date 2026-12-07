/** SPEC 0065 RF6 / AC6 / AC7 — «Exploración de centralitas»: units, estimates, progress, driving pause. */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logDecision: jest.fn() }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: jest.fn(async () => undefined), deactivateKeepAwake: jest.fn() }));
jest.mock('@/services/health_actions', () => ({ presentUnits: jest.fn(async () => ['7E0', '714']) }));
const mockProgress = jest.fn(async (): Promise<unknown[]> => []);
jest.mock('@/services/did_sweep_repository', () => ({ loadSweepProgress: () => mockProgress() }));
const mockStart = jest.fn(async () => null);
const mockCancel = jest.fn();
jest.mock('@/services/did_sweep_runner', () => {
  const actual = jest.requireActual('@/config/did_sweep_ranges');
  return {
    startDidSweep: (...args: unknown[]) => mockStart(...(args as [])),
    cancelDidSweep: (...args: unknown[]) => mockCancel(...(args as [])),
    sweepRanges: (units: string[]) => Object.fromEntries(units.map((u) => [u, actual.defaultRangesFor(u)]))
  };
});

import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { DidSweepSection } from '@/components/DidSweepSection';
import { useDidSweepStore } from '@/store/did_sweep_store';
import { useDeviceStore } from '@/store/device_store';
import { useDrivingStore } from '@/store/driving_store';
import { useCopilotStore } from '@/store/copilot_store';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';

const fakeSession = {} as VgateStack;

beforeEach(() => {
  jest.clearAllMocks();
  mockProgress.mockResolvedValue([]);
  act(() => {
    useDeviceStore.setState({ activeSession: fakeSession });
    useDidSweepStore.setState({ running: false, units: {}, summaries: [], message: null });
    useDrivingStore.getState().reset();
  });
});
afterEach(() => {
  act(() => {
    useDeviceStore.setState({ activeSession: null });
    useDrivingStore.getState().reset();
    useCopilotStore.setState({ enabled: false });
  });
});

describe('DidSweepSection', () => {
  it('lists present units with planned requests and an estimate; «Explorar» starts the selected units', async () => {
    render(<DidSweepSection />);
    expect(await screen.findByTestId('did-sweep-unit-714')).toBeTruthy();
    expect(screen.getByText(/1662 códigos por revisar · ≈ 3 min \(estimado\)/)).toBeTruthy();
    fireEvent.press(screen.getByTestId('did-sweep-check-7E0'));
    fireEvent.press(screen.getByTestId('did-sweep-start'));
    expect(mockStart).toHaveBeenCalledWith(['714'], { rescan: false, custom: [] });
  });

  it('with stored progress offers «Continuar» and «Empezar de cero»', async () => {
    mockProgress.mockResolvedValue([{ ecu: '714', start: 0x1000, end: 0x10ff, doneUntil: 0x10ff, startedAt: 1, updatedAt: 2 }]);
    render(<DidSweepSection />);
    expect(await screen.findByText('Continuar')).toBeTruthy();
    expect(screen.getByText(/1406 códigos por revisar/)).toBeTruthy();
    fireEvent.press(screen.getByTestId('did-sweep-rescan'));
    expect(mockStart).toHaveBeenCalledWith(['7E0', '714'], { rescan: true, custom: [] });
  });

  it('a custom range is validated and passed to the sweep', async () => {
    render(<DidSweepSection />);
    await screen.findByTestId('did-sweep-unit-714');
    fireEvent.changeText(screen.getByTestId('did-sweep-range-ecu'), '714');
    fireEvent.changeText(screen.getByTestId('did-sweep-range-start'), '3000');
    fireEvent.changeText(screen.getByTestId('did-sweep-range-end'), '4000');
    fireEvent.press(screen.getByTestId('did-sweep-range-add'));
    expect(screen.getByText('Como máximo 4096 códigos por rango.')).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('did-sweep-range-end'), '30FF');
    fireEvent.press(screen.getByTestId('did-sweep-range-add'));
    fireEvent.press(screen.getByTestId('did-sweep-start'));
    expect(mockStart).toHaveBeenCalledWith(['7E0', '714'], { rescan: false, custom: [{ ecu: '714', start: 0x3000, end: 0x30ff }] });
  });

  it('shows per-unit progress, the current DID and chunk summaries while running', async () => {
    render(<DidSweepSection />);
    await screen.findByTestId('did-sweep-unit-714');
    act(() =>
      useDidSweepStore.setState({
        running: true,
        units: { '714': { done: 300, total: 1662, hits: 2, currentDid: '2203' } },
        summaries: ['Cuadro · 0x2200-0x22FF: 1 respuesta, 255 no compatibles, 0 protegidos']
      })
    );
    expect(screen.getByTestId('did-sweep-progress-text-714').props.children).toBe('300/1662 · 2 respuestas · 0x2203');
    expect(screen.getByTestId('did-sweep-summary-0')).toBeTruthy();
    fireEvent.press(screen.getByTestId('did-sweep-cancel'));
    expect(mockCancel).toHaveBeenCalledWith('user');
  });

  it('AC7: cannot start while driving; a running sweep pauses when driving starts; co-pilot mode lifts it', async () => {
    render(<DidSweepSection />);
    await screen.findByTestId('did-sweep-unit-714');
    act(() => useDrivingStore.getState().updateSpeed(60));
    expect(screen.getByTestId('did-sweep-driving')).toBeTruthy();
    fireEvent.press(screen.getByTestId('did-sweep-start'));
    expect(mockStart).not.toHaveBeenCalled();
    expect(screen.queryByTestId('did-sweep-range-start')).toBeNull();

    act(() => useDrivingStore.getState().reset());
    act(() => useDidSweepStore.setState({ running: true }));
    expect(mockCancel).not.toHaveBeenCalledWith('driving');
    act(() => useDrivingStore.getState().updateSpeed(60));
    expect(mockCancel).toHaveBeenCalledWith('driving');

    mockCancel.mockClear();
    act(() => {
      useDrivingStore.getState().reset();
      useCopilotStore.setState({ enabled: true });
    });
    act(() => useDrivingStore.getState().updateSpeed(60));
    expect(mockCancel).not.toHaveBeenCalledWith('driving');
  });

  it('pauses the sweep when the screen unmounts', async () => {
    const { unmount } = render(<DidSweepSection />);
    await screen.findByTestId('did-sweep-unit-714');
    unmount();
    expect(mockCancel).toHaveBeenCalledWith('unmount');
  });

  it('a custom range must name a detected unit and selects it', async () => {
    render(<DidSweepSection />);
    await screen.findByTestId('did-sweep-unit-714');
    fireEvent.press(screen.getByTestId('did-sweep-check-714'));
    fireEvent.changeText(screen.getByTestId('did-sweep-range-ecu'), '799');
    fireEvent.changeText(screen.getByTestId('did-sweep-range-start'), '3000');
    fireEvent.changeText(screen.getByTestId('did-sweep-range-end'), '30FF');
    fireEvent.press(screen.getByTestId('did-sweep-range-add'));
    expect(screen.getByText('Esa centralita no está entre las detectadas.')).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('did-sweep-range-ecu'), '714');
    fireEvent.press(screen.getByTestId('did-sweep-range-add'));
    fireEvent.press(screen.getByTestId('did-sweep-start'));
    expect(mockStart).toHaveBeenCalledWith(['7E0', '714'], { rescan: false, custom: [{ ecu: '714', start: 0x3000, end: 0x30ff }] });
  });

  it('cannot start while discovery runs or when the stored progress cannot be read', async () => {
    const { rerender } = render(<DidSweepSection discoveryRunning />);
    await screen.findByTestId('did-sweep-unit-714');
    fireEvent.press(screen.getByTestId('did-sweep-start'));
    expect(mockStart).not.toHaveBeenCalled();
    mockProgress.mockRejectedValue(new Error('sql'));
    rerender(<DidSweepSection />);
    act(() => useDidSweepStore.setState({ running: true }));
    act(() => useDidSweepStore.setState({ running: false }));
    expect(await screen.findByTestId('did-sweep-load-error')).toBeTruthy();
    expect(screen.getByTestId('did-sweep-unit-714')).toBeTruthy();
    fireEvent.press(screen.getByTestId('did-sweep-start'));
    expect(mockStart).not.toHaveBeenCalled();
  });

  it('without a connection the start button is disabled', async () => {
    act(() => useDeviceStore.setState({ activeSession: null }));
    render(<DidSweepSection />);
    await screen.findByTestId('did-sweep-unit-714');
    fireEvent.press(screen.getByTestId('did-sweep-start'));
    expect(mockStart).not.toHaveBeenCalled();
    expect(screen.getByText('Conecta el adaptador para explorar.')).toBeTruthy();
  });
});
