import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logDecision: jest.fn(), logZodError: jest.fn() }));
jest.mock('@/services/vehicle_profile_repository', () => ({ getStoredVoltageProfileId: async () => null, storeVoltageProfileId: async () => undefined }));
const mockDeactivate = jest.fn();
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: async () => undefined, deactivateKeepAwake: (...a: unknown[]) => mockDeactivate(...a) }));
const mockTransport = jest.fn();
jest.mock('@/services/sensor_reader', () => ({ withTransport: (...a: unknown[]) => mockTransport(...a) }));

import { BatteryTestSection } from './BatteryTestSection';

/** Engine state the fake car answers with; each read takes 100 ms. */
let engine: 'off' | 'cranking' | 'on' = 'off';
const connector = {
  readSupplyVoltage: async () => ({ off: 12.6, cranking: 10.5, on: 14.2 })[engine],
  sendAll: async (r: Buffer) => {
    const n = r[1] === 0x0c ? (engine === 'on' ? 3200 : 0) : engine === 'on' ? 14200 : 12600;
    return [Buffer.from([0x41, r[1], n >> 8, n & 0xff])];
  }
};
const advance = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const title = () => screen.getByTestId('health-battery-step-title').props.children as string;

beforeEach(() => {
  jest.useFakeTimers();
  engine = 'off';
  mockDeactivate.mockReset();
  let chain: Promise<unknown> = Promise.resolve();
  mockTransport.mockReset().mockImplementation((fn: (s: unknown) => Promise<unknown>) => {
    const run = chain.then(() => new Promise((r) => { setTimeout(r, 100); })).then(() => fn({ connector }));
    chain = run.catch(() => undefined);
    return run;
  });
});
afterEach(() => { jest.useRealTimers(); });

async function untilCrank() {
  fireEvent.press(screen.getByTestId('health-battery-action'));
  await advance(12_000);
  expect(title()).toMatch(/ARRANCA AHORA/);
}

describe('BatteryTestSection (SPEC 0087 AC9)', () => {
  it('guides through the steps and shows the four results', async () => {
    render(<BatteryTestSection connected blocked={false} />);
    fireEvent.press(screen.getByTestId('health-battery-parked-rested'));
    fireEvent.press(screen.getByTestId('health-battery-type-efb'));
    await untilCrank();
    engine = 'cranking';
    await advance(800);
    engine = 'on';
    await advance(3000);
    expect(title()).toMatch(/Ralentí/);
    await advance(60_000);
    for (const id of ['rest', 'crank', 'idle', 'load']) {
      expect(screen.getByTestId(`health-battery-${id}`).props.accessibilityLabel).toMatch(/^Correcto/);
    }
    expect(screen.queryByTestId('health-battery-step')).toBeNull();
  });

  it('cancel stops the reads and leaves no result', async () => {
    render(<BatteryTestSection connected blocked={false} />);
    await untilCrank();
    fireEvent.press(screen.getByTestId('health-battery-cancel'));
    expect(screen.getByText(/Prueba cancelada/)).toBeTruthy();
    await advance(1000);
    const calls = mockTransport.mock.calls.length;
    await advance(60_000);
    expect(mockTransport.mock.calls.length).toBe(calls);
    expect(screen.queryByTestId('health-battery-rest')).toBeNull();
  });

  it('a link drop keeps the rest value, even when it reconnects at once', async () => {
    const { rerender } = render(<BatteryTestSection connected blocked={false} />);
    await untilCrank();
    rerender(<BatteryTestSection connected={false} blocked={false} />);
    rerender(<BatteryTestSection connected blocked={false} />);
    await advance(2000);
    expect(screen.getByText(/Se ha perdido la conexión/)).toBeTruthy();
    expect(screen.getByTestId('health-battery-rest')).toBeTruthy();
    expect(screen.getByTestId('health-battery-crank').props.accessibilityLabel).toMatch(/^No disponible/);
  });

  it('driving cancels it and blocks a new one', async () => {
    const { rerender } = render(<BatteryTestSection connected blocked={false} />);
    await untilCrank();
    rerender(<BatteryTestSection connected blocked />);
    await advance(1000);
    expect(screen.queryByTestId('health-battery-step')).toBeNull();
    const calls = mockTransport.mock.calls.length;
    fireEvent.press(screen.getByTestId('health-battery-action'));
    await advance(5000);
    expect(mockTransport.mock.calls.length).toBe(calls);
  });

  it('leaves no timer and no reads after unmounting', async () => {
    const { unmount } = render(<BatteryTestSection connected blocked={false} />);
    fireEvent.press(screen.getByTestId('health-battery-action'));
    await advance(3000);
    unmount();
    await jest.advanceTimersByTimeAsync(500);
    const calls = mockTransport.mock.calls.length;
    await jest.advanceTimersByTimeAsync(60_000);
    expect(mockTransport.mock.calls.length).toBe(calls);
    expect(mockDeactivate).toHaveBeenCalledWith('battery-test');
  });
});
