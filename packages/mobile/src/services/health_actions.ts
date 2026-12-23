import { mergeUnitDtcs, readDtcReport, type DtcReport } from '@/application/services/dtc_service';
import { readUnitDtcs } from '@/application/services/unit_dtc_service';
import { readMonitorResults } from '@/application/services/monitor_results_service';
import { loadUnitIdentifications } from '@/services/unit_identification_repository';
import { LOCAL_VEHICLE_ID } from '@/config/vehicle';
import { ENGINE_ECU_ADDRESS } from '@/core/constants/ecu_names';
import { runPreItv, type PreItvResult } from '@/application/services/pre_itv_service';
import { runUsedCarCheck, type UsedCarResult } from '@/application/services/used_car_service';
import { analyzeDrift, type DriftMetric, type DriftResult } from '@/application/services/drift_detection';
import { decodeReadiness, type ReadinessStatus } from '@/core/value_objects/readiness';
import { parseMode01Response } from '@/infrastructure/raw_read_codec';
import { withTransport } from '@/services/sensor_reader';
import { loadBaselineSeries } from '@/services/baseline_repository';
import { useHealthReportStore } from '@/store/health_report_store';
import { saveDtcReadEvent } from '@/services/history_repository';

/**
 * Use cases of the Health screen already wired to the transport (P1-10): each
 * one takes the mutex once (`interactive` priority) and the screen only paints.
 */
export async function readDtcs(): Promise<DtcReport> {
  const obd = await withTransport((s) => readDtcReport(s.connector));
  // SPEC 0063: every request below is its own mutex op (never nested), so live polling interleaves.
  const units = await presentUnits();
  const unitResults = await readUnitDtcs({ request: (ecu, data) => withTransport((s) => s.connector.send(data, ecu)) }, units);
  const monitors = await readMonitorResults({
    request: async (data) => {
      const messages = await withTransport((s) => s.connector.sendAllEcu(data));
      const engine = messages.find((m) => m.ecu === '7E8') ?? messages[0];
      if (!engine) throw new Error('NO DATA');
      return engine.data;
    }
  });
  return mergeUnitDtcs(obd, unitResults, monitors);
}

/** SPEC 0063: the engine plus every unit the last discovery identified (SPEC 0061 cards), engine first. */
export async function presentUnits(): Promise<string[]> {
  const cards = await loadUnitIdentifications(LOCAL_VEHICLE_ID);
  const others = cards.map((c) => c.ecuAddress.toUpperCase()).filter((e) => e !== ENGINE_ECU_ADDRESS);
  return [ENGINE_ECU_ADDRESS, ...[...new Set(others)].sort()];
}
/** SPEC 0087 RF12: monitors since the last clear (PID 01) of the engine ECU; the gearbox answers with its own. */
export async function readMonitors(): Promise<ReadinessStatus> {
  const messages = await withTransport((s) => s.connector.sendAllEcu(Buffer.from([0x01, 0x01])));
  const engine = messages.find((m) => m.ecu === '7E8') ?? messages[0];
  if (!engine) throw new Error('NO DATA');
  return decodeReadiness(parseMode01Response(engine.data, 0x01), true);
}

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
