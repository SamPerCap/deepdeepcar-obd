const mockReadDtcs = jest.fn();
jest.mock('@/services/health_actions', () => ({ readDtcs: (...a: unknown[]) => mockReadDtcs(...a), saveToReport: { dtc: jest.fn() } }));
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logZodError: jest.fn(), logDecision: jest.fn() }));

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { DtcSection } from './DtcSection';
import { useHealthReportStore } from '@/store/health_report_store';
import type { DtcReport, ReportedDtc } from '@/application/services/dtc_service';

const dtc = (code: string, over: Partial<ReportedDtc> = {}): ReportedDtc => ({
  code,
  system: code[0] as ReportedDtc['system'],
  generic: true,
  description: 'Descripción',
  severity: 'high',
  known: true,
  status: 'stored',
  ...over
});

const REPORT: DtcReport = {
  dtcs: [dtc('P0301', { ecu: '7E8' }), dtc('B1234', { ecu: '714', source: 'uds', unitName: 'Cuadro', udsCode: 'B1234-1B', status: 'pending' })],
  freezeFrame: { dtc: { code: 'P0301' } as never, values: [{ pid: 0x0c, data: Buffer.from([0x1a, 0xf8]) }] },
  errors: [{ mode: '07', error: 'Sin respuesta' }],
  units: [
    { ecu: '7E0', unitName: 'Motor', outcome: 'ok', dtcs: [] },
    { ecu: '714', unitName: 'Cuadro', outcome: 'ok', dtcs: [] },
    { ecu: '710', unitName: 'Pasarela', outcome: 'ok', dtcs: [] },
    { ecu: '715', unitName: 'ABS', outcome: 'ok', dtcs: [] },
    { ecu: '746', unitName: 'Clima', outcome: 'no_answer', dtcs: [], message: 'No responde' }
  ],
  monitors: [
    { mid: 0xa3, tid: 0x0b, uasId: 0x24, value: 12, min: 0, max: 10, unit: '', scaled: true, pass: false },
    { mid: 0x01, tid: 0x01, uasId: 0x24, value: 1, min: 0, max: 10, unit: '', scaled: true, pass: true }
  ]
};

describe('DtcSection (SPEC 0076)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useHealthReportStore.getState().reset();
  });

  it('shows the stored last read without pressing «Leer» (segment switch keeps it)', () => {
    useHealthReportStore.setState({ dtc: REPORT });
    render(<DtcSection connected />);
    expect(screen.getByTestId('health-dtc-summary')).toBeTruthy();
    expect(mockReadDtcs).not.toHaveBeenCalled();
  });

  it('units with faults open with their rows; faultless and unread units fold into one line each', () => {
    useHealthReportStore.setState({ dtc: REPORT });
    render(<DtcSection connected />);
    expect(screen.getByTestId('health-dtc-P0301')).toBeTruthy();
    expect(screen.getByTestId('health-dtc-714-B1234')).toBeTruthy();
    expect(screen.getByText('Cuadro · 1 pendiente')).toBeTruthy();
    expect(screen.getByText('Sin averías (2)')).toBeTruthy();
    expect(screen.getByText('Pasarela, ABS')).toBeTruthy();
    expect(screen.queryByTestId('health-dtc-unit-710-note')).toBeNull();
    fireEvent.press(screen.getByTestId('health-dtc-faultless-toggle'));
    expect(screen.getByTestId('health-dtc-unit-715-note').props.children).toBe('ABS: Sin averías');
    expect(screen.getByText('Sin leer (1)')).toBeTruthy();
    fireEvent.press(screen.getByTestId('health-dtc-unit-714-toggle'));
    expect(screen.queryByTestId('health-dtc-714-B1234')).toBeNull();
  });

  it('freeze frame, mode 06 and glossary stay collapsed until opened; mode errors stay visible', () => {
    useHealthReportStore.setState({ dtc: REPORT });
    render(<DtcSection connected />);
    expect(screen.queryByText(/1726/)).toBeNull();
    expect(screen.getByText('Autodiagnóstico del motor (2)')).toBeTruthy();
    expect(screen.getByText('1 fallida')).toBeTruthy();
    expect(screen.queryByTestId('health-monitor-163:11')).toBeNull();
    expect(screen.queryByTestId('health-dtc-glossary')).toBeNull();
    fireEvent.press(screen.getByTestId('health-dtc-freeze-toggle'));
    fireEvent.press(screen.getByTestId('health-monitors-toggle'));
    fireEvent.press(screen.getByTestId('health-dtc-glossary-toggle'));
    expect(screen.getByText(/1726/)).toBeTruthy();
    expect(screen.getByTestId('health-monitor-163:11')).toBeTruthy();
    expect(screen.getByTestId('health-dtc-glossary')).toBeTruthy();
    expect(screen.getByText(/Modo 07/)).toBeTruthy();
  });

  it('all self-tests passing and an empty engine list', () => {
    useHealthReportStore.setState({ dtc: { dtcs: [], freezeFrame: null, errors: [], units: [], monitors: [REPORT.monitors![1]] } });
    const { unmount } = render(<DtcSection connected />);
    expect(screen.getByText('Todas correctas')).toBeTruthy();
    expect(screen.getByTestId('health-dtc-none')).toBeTruthy();
    expect(screen.queryByTestId('health-dtc-glossary-toggle')).toBeNull();
    unmount();
    useHealthReportStore.setState({ dtc: { dtcs: [], freezeFrame: null, errors: [], monitors: [] } });
    render(<DtcSection connected />);
    expect(screen.getByText('Sin resultados guardados')).toBeTruthy();
  });

  it('disabled when it cannot start', () => {
    render(<DtcSection connected={false} />);
    fireEvent.press(screen.getByTestId('health-dtc-action'));
    expect(mockReadDtcs).not.toHaveBeenCalled();
  });
});
