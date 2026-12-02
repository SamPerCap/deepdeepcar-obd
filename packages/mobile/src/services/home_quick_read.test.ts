const mockReadiness = jest.fn();
const mockDtc = jest.fn();
const mockVin = jest.fn();
jest.mock('@/services/history_repository', () => ({ saveDtcReadEvent: jest.fn(async () => null), saveHealthCheckEvent: jest.fn(async () => null), saveReportEvent: jest.fn(async () => null) }));
jest.mock('@/application/services/pre_itv_service', () => ({ readReadiness: () => mockReadiness() }));
jest.mock('@/application/services/dtc_service', () => ({ readDtcReport: () => mockDtc() }));
jest.mock('@/application/services/used_car_service', () => ({ readVin: () => mockVin() }));
jest.mock('@/services/sensor_reader', () => ({
  withTransport: (fn: (s: unknown) => Promise<unknown>) => fn({ connector: {} })
}));
jest.mock('@/lib/logger', () => ({ logWarn: jest.fn() }));

import { quickRead } from '@/services/home_quick_read';
import { useHealthReportStore } from '@/store/health_report_store';

const REPORT = { dtcs: [], freezeFrame: null, errors: [] };

describe('quickRead (bloque C, U1/U2)', () => {
  beforeEach(() => {
    useHealthReportStore.getState().reset();
    jest.clearAllMocks();
  });

  it('saves DTC, warning lamp and VIN in the store', async () => {
    mockReadiness.mockResolvedValue({ milOn: true });
    mockDtc.mockResolvedValue(REPORT);
    mockVin.mockResolvedValue('VSSZZZ6JZHR000001');
    await quickRead();
    const s = useHealthReportStore.getState();
    expect(s.dtc).toBe(REPORT);
    expect(s.milOn).toBe(true);
    expect(s.vin).toBe('VSSZZZ6JZHR000001');
  });

  it('if PID 01 fails, continues with the DTCs and leaves the lamp as unread', async () => {
    mockReadiness.mockRejectedValue(new Error('NO DATA'));
    mockDtc.mockResolvedValue(REPORT);
    mockVin.mockResolvedValue(null);
    await quickRead();
    expect(useHealthReportStore.getState().milOn).toBeNull();
    expect(useHealthReportStore.getState().dtc).toBe(REPORT);
  });

  it('if the DTCs fail, propagates the error and does not touch the store', async () => {
    mockReadiness.mockResolvedValue({ milOn: false });
    mockDtc.mockRejectedValue(new Error('timeout'));
    await expect(quickRead()).rejects.toThrow('timeout');
    expect(useHealthReportStore.getState().dtc).toBeNull();
  });
});
