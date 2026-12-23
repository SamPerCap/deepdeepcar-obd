let mockCards: unknown[] = [];
jest.mock('@/services/unit_identification_repository', () => ({ loadUnitIdentifications: jest.fn(async () => mockCards) }));
let mockReports: unknown[] = [];
jest.mock('@/services/discovery_repository', () => ({ loadDiscoveryReports: jest.fn(async () => mockReports) }));

import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { UnitDetailScreen } from './UnitDetailScreen';
import { useHealthReportStore } from '@/store/health_report_store';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import type { DtcReport, ReportedDtc } from '@/application/services/dtc_service';

const dtc = (code: string, ecu: string): ReportedDtc => ({
  code,
  system: code[0] as ReportedDtc['system'],
  generic: false,
  description: 'Descripción',
  severity: 'unknown',
  known: false,
  status: 'stored',
  ecu,
  source: 'uds',
  unitName: 'u'
});

async function renderUnit(address: string, navigate = jest.fn()): Promise<jest.Mock> {
  render(<UnitDetailScreen navigation={{ navigate } as never} route={{ key: 'u', name: 'UnitDetail', params: { address } } as never} />);
  await act(async () => {
    await Promise.resolve();
  });
  return navigate;
}

describe('UnitDetailScreen (SPEC 0075 RF5)', () => {
  beforeEach(() => {
    useHealthReportStore.getState().reset();
    mockCards = [
      { ecuAddress: '714', readAt: 1, partNumber: 'ZZZ920SIM01' },
      { ecuAddress: '710', readAt: 1 }
    ];
    mockReports = [
      DiscoveryReport.create('v', '714', [DiscoveredCode.create({ kind: 'DID', id: '2203', ecuAddress: '714', status: 'SUPPORTED', payloadLength: 1, sampleBytes: [1] })])
    ];
  });

  it('identification fields, unread faults and the sensors link with the unit name as query', async () => {
    const navigate = await renderUnit('714');
    expect(screen.getByTestId('unit-detail-title').props.children[0]).toBe('Cuadro de instrumentos');
    expect(screen.getByTestId('unit-detail-field-Referencia').props.children).toBe('ZZZ920SIM01');
    expect(screen.getByTestId('unit-detail-faults-unread')).toBeTruthy();
    fireEvent.press(screen.getByTestId('unit-detail-sensors'));
    expect(navigate).toHaveBeenCalledWith('Explorer', { segment: 'sensors', query: 'Cuadro de instrumentos' });
    fireEvent.press(screen.getByTestId('unit-detail-read-faults'));
    expect(navigate).toHaveBeenLastCalledWith('Health', { segment: 'faults' });
    fireEvent.press(screen.getByTestId('unit-detail-sweep'));
    expect(navigate).toHaveBeenLastCalledWith('Health', { segment: 'units', advanced: true }); // SPEC 0077
  });

  it('shows the sensor count of that unit', async () => {
    await renderUnit('714');
    expect(screen.getByText('Sensores de esta centralita: 1')).toBeTruthy();
  });

  it('only this unit’s faults from the last read', async () => {
    const report: DtcReport = {
      dtcs: [dtc('B1234', '714'), dtc('U0100', '710')],
      freezeFrame: null,
      errors: [],
      units: [
        { ecu: '714', unitName: 'Cuadro', outcome: 'ok', dtcs: [] },
        { ecu: '710', unitName: 'Pasarela', outcome: 'ok', dtcs: [] }
      ]
    };
    useHealthReportStore.setState({ dtc: report });
    await renderUnit('714');
    expect(screen.getByTestId('unit-detail-dtc-B1234')).toBeTruthy();
    expect(screen.queryByTestId('unit-detail-dtc-U0100')).toBeNull();
  });

  it('faultless unit and a unit without identification', async () => {
    useHealthReportStore.setState({ dtc: { dtcs: [], freezeFrame: null, errors: [], units: [{ ecu: '710', unitName: 'Pasarela', outcome: 'ok', dtcs: [] }] } });
    await renderUnit('710');
    expect(screen.getByTestId('unit-detail-faults-note').props.children).toBe('Sin averías');
    expect(screen.getByText('Responde, pero no ha dado su identificación.')).toBeTruthy();
  });

  it('shows the failure type and the single-source note on a fault row (SPEC 0086)', async () => {
    useHealthReportStore.setState({
      dtc: {
        dtcs: [{ ...dtc('B1234', '714'), udsCode: 'B1234-11', singleSource: true }],
        freezeFrame: null,
        errors: [],
        units: [{ ecu: '714', unitName: 'Cuadro', outcome: 'ok', dtcs: [] }]
      }
    });
    await renderUnit('714');
    expect(screen.getByText(/Descripción Tipo de fallo: cortocircuito a masa\. Descripción de una sola fuente/)).toBeTruthy();
  });
});
