import { readDtcReport, type DtcReport } from '@/application/services/dtc_service';
import { runPreItv, type PreItvResult } from '@/application/services/pre_itv_service';
import { runUsedCarCheck, type UsedCarResult } from '@/application/services/used_car_service';
import { analyzeDrift, type DriftMetric, type DriftResult } from '@/application/services/drift_detection';
import { withTransport } from '@/services/sensor_reader';
import { loadBaselineSeries } from '@/services/baseline_repository';
import { useHealthReportStore } from '@/store/health_report_store';
import { saveDtcReadEvent } from '@/services/history_repository';

/**
 * Use cases of the Health screen already wired to the transport (P1-10): each
 * one takes the mutex once (`interactive` priority) and the screen only paints.
 */
export const readDtcs = (): Promise<DtcReport> => withTransport((s) => readDtcReport(s.connector));
export const checkPreItv = (): Promise<PreItvResult> => withTransport((s) => runPreItv(s.connector));
export const checkUsedCar = (): Promise<UsedCarResult> => withTransport((s) => runUsedCarCheck(s.connector));

export const DRIFT_METRICS: readonly DriftMetric[] = ['restVoltage', 'chargeVoltage', 'fuelTrim', 'warmCoolantMax'];
export async function loadDrift(): Promise<DriftResult[]> {
  const series = await loadBaselineSeries();
  return DRIFT_METRICS.map((m) => analyzeDrift(m, series[m] ?? []));
}

/** Stable setters of the report store (0053): they do not change between renders. */
export const saveToReport = {
  dtc: (r: DtcReport) => {
    useHealthReportStore.getState().set('dtc', r);
    void saveDtcReadEvent(r); // UI paso 3: Historial
  },
  preItv: (r: PreItvResult) => useHealthReportStore.getState().set('preItv', r),
  usedCar: (r: UsedCarResult) => useHealthReportStore.getState().set('usedCar', r),
  drift: (r: DriftResult[]) => useHealthReportStore.getState().set('drift', r)
};
