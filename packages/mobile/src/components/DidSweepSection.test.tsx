/** SPEC 0065 RF6 / SPEC 0071 AC7 — «Exploración de centralitas» and the Home summary line. */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logDecision: jest.fn() }));
const mockPause = jest.fn();
const mockResume = jest.fn(async () => undefined);
const mockSetEnabled = jest.fn(async () => undefined);
jest.mock('@/services/did_sweep_background', () => ({
  pauseBackgroundSweep: () => mockPause(),
  resumeBackgroundSweep: (...args: unknown[]) => mockResume(...(args as [])),
  setBackgroundSweepEnabled: (...args: unknown[]) => mockSetEnabled(...(args as [])),
  refreshSweepOverview: jest.fn(async () => undefined)
}));
const mockReset = jest.fn(async () => undefined);
jest.mock('@/services/did_sweep_repository', () => ({ resetSweepUnit: (...args: unknown[]) => mockReset(...(args as [])) }));
const mockSetOrder = jest.fn(async () => undefined);
jest.mock('@/services/did_sweep_settings', () => ({ setSweepOrder: (...args: unknown[]) => mockSetOrder(...(args as [])) }));

import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { DidSweepSection, MAX_LISTED_HITS } from '@/components/DidSweepSection';
import { SweepSummaryLine } from '@/components/SweepSummaryLine';
import { useDidSweepStore, type SweepOverview } from '@/store/did_sweep_store';
import { useDeviceStore } from '@/store/device_store';
import { useDrivingStore } from '@/store/driving_store';
import { unitProgress } from '@/lib/did_sweep_progress';
import type { SweepProgress } from '@/application/services/did_sweep_plan';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { resetDiscoveryStoreForTests, useDiscoveryStore } from '@/store/discovery_store';

const fakeSession = {} as VgateStack;
/** Text of a <Text> element (children joined). */
const textOf = (el: { props: { children?: unknown } }): string => {
  const c = el.props.children;
  return Array.isArray(c) ? c.join('') : String(c);
};
const row = (ecu: string, start: number, doneUntil: number): SweepProgress => ({ ecu, start, end: start | 0xff, doneUntil, startedAt: 1, updatedAt: 2 });
const hit = (did: number) => ({ ecu: '714', did: did.toString(16).toUpperCase().padStart(4, '0'), hex: '0102030405060708090A', session: '01' as const });

const OVERVIEW: SweepOverview = {
  present: ['7E0', '714'],
  progress: [row('714', 0x1000, 0x10ff), row('714', 0x2000, 0x207f), row('7E0', 0x1000, 0x10ff)],
  hits: Array.from({ length: MAX_LISTED_HITS + 2 }, (_, i) => hit(0x1000 + i)),
  order: ['714'],
  enabled: true
};

function setOverview(o: SweepOverview = OVERVIEW, extra: Partial<ReturnType<typeof useDidSweepStore.getState>> = {}): void {
  act(() => useDidSweepStore.setState({ overview: o, running: false, runningEcu: null, units: {}, pauseReason: null, message: null, ...extra }));
}

beforeEach(() => {
  jest.clearAllMocks();
  act(() => {
    useDeviceStore.setState({ activeSession: fakeSession });
    useDrivingStore.getState().reset();
  });
  setOverview();
});
afterEach(() => {
  act(() => {
    useDeviceStore.setState({ activeSession: null });
    useDrivingStore.getState().reset();
  });
});

describe('DidSweepSection', () => {
  it('SPEC 0075: a running discovery (store) blocks starting a sweep', () => {
    useDiscoveryStore.setState({ running: true });
    render(<DidSweepSection />);
    expect(screen.getByText('Espera a que termine la detección de sensores.')).toBeTruthy();
    resetDiscoveryStoreForTests();
  });

  it('one row per unit in sweep order with %, hits and state', () => {
    render(<DidSweepSection />);
    const cuadro = unitProgress('714', OVERVIEW.progress).pct;
    const motor = unitProgress('7E0', OVERVIEW.progress).pct;
    expect(textOf(screen.getByTestId('did-sweep-row-text-714'))).toBe(`${cuadro} % · ${MAX_LISTED_HITS + 2} resp. · En curso`);
    expect(textOf(screen.getByTestId('did-sweep-row-text-7E0'))).toBe(`${motor} % · 0 resp. · En curso`);
    expect(screen.queryByTestId('did-sweep-detail-714')).toBeNull();
  });

  it('expanding a unit shows at most 12 hits, the per-range summary and its controls', () => {
    render(<DidSweepSection />);
    fireEvent.press(screen.getByTestId('did-sweep-row-714'));
    expect(screen.getByText('0x1000: 0102030405060708…')).toBeTruthy();
    expect(screen.getByText('y 2 más')).toBeTruthy();
    expect(screen.getByText('0x1000-0x10FF: 100 %, 14 respuestas')).toBeTruthy();
    expect(screen.getByText('0x2000-0x20FF: 50 %')).toBeTruthy();
    expect(textOf(screen.getByTestId('did-sweep-ranges-714'))).toBe('0 rangos completos sin respuestas · 5 sin empezar');
    fireEvent.press(screen.getByTestId('did-sweep-first-714'));
    fireEvent.press(screen.getByTestId('did-sweep-reset-714'));
    expect(mockSetOrder).toHaveBeenCalledWith(['714']);
    expect(mockReset).toHaveBeenCalledWith('seat-ibiza-6f', '714');
  });

  it('«Reiniciar» resumes the background sweep so the reset unit is picked up again', async () => {
    render(<DidSweepSection />);
    fireEvent.press(screen.getByTestId('did-sweep-row-714'));
    await act(async () => {
      fireEvent.press(screen.getByTestId('did-sweep-reset-714'));
    });
    expect(mockReset).toHaveBeenCalledWith('seat-ibiza-6f', '714');
    expect(mockResume).toHaveBeenCalledWith();
  });

  it('«Primero» on the engine puts it at the front of the stored order', () => {
    render(<DidSweepSection />);
    fireEvent.press(screen.getByTestId('did-sweep-row-7E0'));
    fireEvent.press(screen.getByTestId('did-sweep-first-7E0'));
    expect(mockSetOrder).toHaveBeenCalledWith(['7E0', '714']);
  });

  it('running: status with the unit and DID, «Pausar»; paused by the user: «Reanudar»', () => {
    setOverview(OVERVIEW, { running: true, runningEcu: '714', units: { '714': { done: 3, total: 10, hits: 0, currentDid: '2081' } } });
    const { unmount } = render(<DidSweepSection />);
    expect(textOf(screen.getByTestId('did-sweep-status'))).toBe('Explorando Cuadro de instrumentos (714) · 0x2081');
    fireEvent.press(screen.getByTestId('did-sweep-pause'));
    expect(mockPause).toHaveBeenCalled();
    unmount();
    setOverview(OVERVIEW, { pauseReason: 'user' });
    render(<DidSweepSection />);
    expect(textOf(screen.getByTestId('did-sweep-status'))).toMatch(/En pausa hasta que pulses «Reanudar»/);
    fireEvent.press(screen.getByTestId('did-sweep-start'));
    expect(screen.getByText('Reanudar')).toBeTruthy();
    expect(mockResume).toHaveBeenCalledWith();
  });

  it('the background switch saves the setting', () => {
    render(<DidSweepSection />);
    fireEvent(screen.getByTestId('did-sweep-background'), 'valueChange', false);
    expect(mockSetEnabled).toHaveBeenCalledWith(false);
  });

  it('a custom range starts at once; an invalid one shows the Spanish reason', () => {
    render(<DidSweepSection />);
    fireEvent.changeText(screen.getByTestId('did-sweep-range-ecu'), '7E0');
    fireEvent.changeText(screen.getByTestId('did-sweep-range-start'), '0000');
    fireEvent.changeText(screen.getByTestId('did-sweep-range-end'), '01FF');
    fireEvent.press(screen.getByTestId('did-sweep-range-add'));
    expect(mockResume).toHaveBeenCalledWith([{ ecu: '7E0', start: 0, end: 0x1ff }]);
    fireEvent.changeText(screen.getByTestId('did-sweep-range-ecu'), '746');
    fireEvent.changeText(screen.getByTestId('did-sweep-range-start'), '0000');
    fireEvent.changeText(screen.getByTestId('did-sweep-range-end'), '00FF');
    fireEvent.press(screen.getByTestId('did-sweep-range-add'));
    expect(screen.getByText('Esa centralita no está entre las detectadas.')).toBeTruthy();
  });

  it('driving: no text fields (P1-17); disconnected: explore disabled', () => {
    act(() => useDrivingStore.setState({ driving: true }));
    const { unmount } = render(<DidSweepSection />);
    expect(screen.queryByTestId('did-sweep-range-ecu')).toBeNull();
    unmount();
    act(() => {
      useDrivingStore.getState().reset();
      useDeviceStore.setState({ activeSession: null });
    });
    render(<DidSweepSection />);
    expect(screen.getByTestId('did-sweep-start').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('a unit not found by the last discovery is «No presente», without controls', () => {
    setOverview({ ...OVERVIEW, progress: [...OVERVIEW.progress, row('715', 0x2300, 0x23ff)] });
    render(<DidSweepSection />);
    expect(textOf(screen.getByTestId('did-sweep-row-text-715'))).toMatch(/No presente/);
    fireEvent.press(screen.getByTestId('did-sweep-row-715'));
    expect(screen.queryByTestId('did-sweep-first-715')).toBeNull();
  });
});

describe('SweepSummaryLine', () => {
  it('SPEC 0077: pressable when given onPress', () => {
    const onPress = jest.fn();
    render(<SweepSummaryLine onPress={onPress} />);
    fireEvent.press(screen.getByTestId('sweep-strip'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('one line while connected', () => {
    render(<SweepSummaryLine />);
    const cuadro = unitProgress('714', OVERVIEW.progress).pct;
    const motor = unitProgress('7E0', OVERVIEW.progress).pct;
    expect(textOf(screen.getByTestId('home-sweep-summary'))).toBe(`Exploración: Cuadro ${cuadro} % · Motor ${motor} %`);
  });

  it('nothing when disconnected, before the overview loads, or when every unit is complete and idle', () => {
    act(() => useDeviceStore.setState({ activeSession: null }));
    const { unmount } = render(<SweepSummaryLine />);
    expect(screen.queryByTestId('home-sweep-summary')).toBeNull();
    unmount();
    act(() => useDeviceStore.setState({ activeSession: fakeSession, }));
    act(() => useDidSweepStore.setState({ overview: null }));
    const second = render(<SweepSummaryLine />);
    expect(screen.queryByTestId('home-sweep-summary')).toBeNull();
    second.unmount();
    setOverview({ ...OVERVIEW, present: ['712'], progress: [row('712', 0x1800, 0x18ff), { ...row('712', 0xf180, 0xf1ff), end: 0xf1ff }, row('712', 0x0400, 0x04ff), row('712', 0x0600, 0x06ff)] });
    render(<SweepSummaryLine />);
    expect(screen.queryByTestId('home-sweep-summary')).toBeNull();
  });
});
