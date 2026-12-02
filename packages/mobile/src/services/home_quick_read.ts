/**
 * Audit 2026-11-29, block C (U1/U2): «Leer averías» from Home in one tap.
 * Reads the warning lamp (01 01), DTCs (03/07 + freeze frame) and VIN (09 02) in a single
 * transport operation and leaves the result in the report store.
 * Read-only (the modes go through each service's whitelist).
 */
import { readDtcReport, type DtcReport } from '@/application/services/dtc_service';
import { readReadiness } from '@/application/services/pre_itv_service';
import { readVin } from '@/application/services/used_car_service';
import { withTransport } from '@/services/sensor_reader';
import { useHealthReportStore } from '@/store/health_report_store';
import { logWarn } from '@/lib/logger';
import { errorMeta } from '@/lib/error_meta';
import { saveDtcReadEvent } from '@/services/history_repository';

export interface QuickReadResult {
  readonly dtc: DtcReport;
  readonly milOn: boolean | null;
  readonly vin: string | null;
}

export async function quickRead(): Promise<QuickReadResult> {
  const result = await withTransport(async (s) => {
    let milOn: boolean | null = null;
    try {
      milOn = (await readReadiness(s.connector)).milOn;
    } catch (error) {
      logWarn('home_quick_read', 'readiness unavailable', errorMeta(error)); // carry on: the DTCs matter more
    }
    const dtc = await readDtcReport(s.connector);
    const vin = await readVin(s.connector);
    return { dtc, milOn, vin };
  });
  const store = useHealthReportStore.getState();
  store.set('dtc', result.dtc);
  void saveDtcReadEvent(result.dtc); // UI paso 3: Historial
  store.setQuickRead({ milOn: result.milOn, vin: result.vin });
  return result;
}
