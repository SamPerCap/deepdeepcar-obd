import { create } from 'zustand';
import type { DtcReport } from '@/application/services/dtc_service';
import type { PreItvResult } from '@/application/services/pre_itv_service';
import type { UsedCarResult } from '@/application/services/used_car_service';
import type { HealthCheckResult } from '@/application/services/health_check_service';
import type { DriftResult } from '@/application/services/drift_detection';

/** SPEC 0053 — latest results of the health screen (in memory) for the exportable report. */
export interface HealthReportData {
  dtc: DtcReport | null;
  preItv: PreItvResult | null;
  usedCar: UsedCarResult | null;
  health: HealthCheckResult | null;
  drift: DriftResult[] | null;
}

/** Block C (U1): the last thing read for the Home summary (not part of the report). */
export interface QuickReadData {
  /** Engine light (PID 01 01, bit 7 of A); null = not read. */
  milOn: boolean | null;
  /** VIN (mode 09 02); only shown on screen, never logged. */
  vin: string | null;
}

interface HealthReportStore extends HealthReportData, QuickReadData {
  setQuickRead: (data: QuickReadData) => void;
  set: <K extends keyof HealthReportData>(key: K, value: HealthReportData[K]) => void;
  reset: () => void;
}

const EMPTY: HealthReportData & QuickReadData = { dtc: null, preItv: null, usedCar: null, health: null, drift: null, milOn: null, vin: null };

export const useHealthReportStore = create<HealthReportStore>((set) => ({
  ...EMPTY,
  setQuickRead: (data) => set(data),
  set: (key, value) => set({ [key]: value } as Partial<HealthReportData>),
  reset: () => set(EMPTY)
}));
