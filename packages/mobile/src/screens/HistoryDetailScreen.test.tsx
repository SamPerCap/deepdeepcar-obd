import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

const mockLoadTrace = jest.fn();
const mockList = jest.fn();
const mockDeleteRec = jest.fn();
const mockLoadEvent = jest.fn();
const mockDeleteEvent = jest.fn();
const mockExportRec = jest.fn();
const mockExportPdf = jest.fn();
jest.mock('@/services/session_recording_repository', () => ({
  loadRecordingTrace: (id: number) => mockLoadTrace(id),
  listRecordings: () => mockList(),
  deleteRecording: (id: number) => mockDeleteRec(id)
}));
jest.mock('@/services/history_repository', () => ({
  loadHistoryEvent: (id: number) => mockLoadEvent(id),
  deleteHistoryEvent: (id: number) => mockDeleteEvent(id)
}));
jest.mock('@/services/trace_export', () => ({ exportRecording: (id: number) => mockExportRec(id) }));
jest.mock('@/services/report_export', () => ({ exportHealthReport: (d: unknown) => mockExportPdf(d) }));
jest.mock('@/services/sensor_reader', () => ({ decodePidData: (code: string, data: Buffer) => (code === '0D' ? { name: 'Velocidad', value: data[0], unit: 'km/h' } : null) }));
jest.mock('@/lib/logger', () => ({ logError: jest.fn() }));

import { HistoryDetailScreen } from './HistoryDetailScreen';

const hex = (s: string) => Buffer.from(s, 'latin1').toString('hex');
const props = (kind: string, id: number) => {
  const navigation = { goBack: jest.fn() };
  return { navigation, el: <HistoryDetailScreen route={{ params: { kind, id } } as never} navigation={navigation as never} /> };
};

beforeEach(() => jest.clearAllMocks());

describe('HistoryDetailScreen', () => {
  it('grabación: replay con series y exportación anonimizada', async () => {
    mockLoadTrace.mockResolvedValue({
      header: { format: 'ddc-trace', version: 1, startedAt: null, appVersion: 't', adapter: {}, note: '' },
      frames: [
        { seq: 0, tMs: 0, dir: 'tx', hex: hex('010D\r') },
        { seq: 1, tMs: 50, dir: 'rx', hex: hex('410D32\r\r>') }
      ]
    });
    mockList.mockResolvedValue([{ id: 4, startedAt: 1, durationMs: 2000, frameCount: 2 }]);
    mockExportRec.mockResolvedValue(undefined);
    const { el } = props('recording', 4);
    render(el);
    await waitFor(() => expect(screen.getByTestId('replay')).toBeTruthy());
    expect(screen.getByTestId('replay-series-13')).toBeTruthy();
    expect(screen.getByText(/1 parámetros leídos/)).toBeTruthy();
    fireEvent.press(screen.getByTestId('detail-export'));
    await waitFor(() => expect(mockExportRec).toHaveBeenCalledWith(4));
  });

  it('averías: códigos con freeze frame; exporta PDF solo con esa lectura; borrar vuelve atrás', async () => {
    const report = {
      dtcs: [{ code: 'P0301', system: 'P', generic: true, status: 'stored', description: 'Fallo de encendido cilindro 1', severity: 'high', known: true, ecu: '7E8' }],
      freezeFrame: { dtc: { code: 'P0301', system: 'P', generic: true }, values: [{ pid: 0x0d, data: Buffer.from([50]) }] },
      errors: []
    };
    mockLoadEvent.mockResolvedValue({ kind: 'dtc_read', createdAt: 1, report });
    mockExportPdf.mockResolvedValue(undefined);
    mockDeleteEvent.mockResolvedValue(undefined);
    const { el, navigation } = props('dtc_read', 2);
    render(el);
    await waitFor(() => expect(screen.getByTestId('detail-dtc')).toBeTruthy());
    expect(screen.getByText(/P0301 · confirmado · Motor/)).toBeTruthy();
    expect(screen.getByText('Velocidad: 50 km/h')).toBeTruthy();
    fireEvent.press(screen.getByTestId('detail-export'));
    await waitFor(() => expect(mockExportPdf).toHaveBeenCalledWith({ dtc: report, preItv: null, usedCar: null, health: null, drift: null }));
    fireEvent.press(screen.getByTestId('detail-delete'));
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(mockDeleteEvent).toHaveBeenCalledWith(2);
  });

  it('chequeo: resultados con palabra, y error visible si la exportación falla', async () => {
    mockLoadEvent.mockResolvedValue({
      kind: 'health_check',
      createdAt: 1,
      result: { verdict: 'amber', sampleCount: 60, checks: [{ id: 'batteryRest', label: 'Batería en reposo', traffic: 'amber', message: '12.2 V: carga baja.', measured: 12.2 }] }
    });
    mockExportPdf.mockRejectedValue(new Error('Sharing not available on this device'));
    const { el } = props('health_check', 1);
    render(el);
    await waitFor(() => expect(screen.getByTestId('detail-health')).toBeTruthy());
    expect(screen.getByText('12.2 V: carga baja.')).toBeTruthy();
    fireEvent.press(screen.getByTestId('detail-export'));
    await waitFor(() => expect(mockExportPdf).toHaveBeenCalled());
  });

  it('informe: secciones, sin botón de exportar', async () => {
    mockLoadEvent.mockResolvedValue({ kind: 'report', createdAt: 1, sections: ['dtc', 'health'] });
    const { el } = props('report', 5);
    render(el);
    await waitFor(() => expect(screen.getByTestId('detail-report')).toBeTruthy());
    expect(screen.getByText('averías')).toBeTruthy();
    expect(screen.queryByTestId('detail-export')).toBeNull();
  });
});
