import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logDecision: jest.fn(), logZodError: jest.fn() }));
const mockSend = jest.fn();
jest.mock('@/services/sensor_reader', () => ({ withTransport: (fn: (s: unknown) => unknown) => fn({ connector: { sendAllEcu: mockSend } }) }));

import { MonitorGuideSection } from './MonitorGuideSection';

const reply = (ecu: string, ...d: number[]) => ({ ecu, data: Buffer.from([0x41, 0x01, ...d]) });

describe('MonitorGuideSection (SPEC 0087 AC10)', () => {
  it('shows the engine monitors that are left, not those of the gearbox', async () => {
    // gearbox: nothing supported; engine: catalyst + evap + O2 sensor supported, evap incomplete
    mockSend.mockResolvedValue([reply('7E9', 0, 0, 0, 0), reply('7E8', 0, 0x07, 0x25, 0x04)]);
    const { rerender } = render(<MonitorGuideSection connected driving={false} />);
    fireEvent.press(screen.getByTestId('health-monitors-action'));
    await waitFor(() => expect(screen.getByText('Falta 1 de 6 por completar.')).toBeTruthy());
    expect(mockSend).toHaveBeenCalledWith(Buffer.from([0x01, 0x01]));
    expect(screen.getByTestId('health-monitors-evap')).toBeTruthy();
    expect(screen.queryByTestId('health-monitors-catalyst')).toBeNull();
    expect(screen.getByText(/orientación general/)).toBeTruthy();
    rerender(<MonitorGuideSection connected driving />);
    expect(screen.queryByTestId('health-monitors-evap')).toBeNull();
  });

  it('shows a readable error when the car does not answer', async () => {
    mockSend.mockResolvedValue([]);
    render(<MonitorGuideSection connected driving={false} />);
    fireEvent.press(screen.getByTestId('health-monitors-action'));
    await waitFor(() => expect(screen.getByText(/no devolvió datos/)).toBeTruthy());
  });
});
