import type { Traffic } from '@/core/value_objects/traffic';
import type { VoltageProfile } from '@/core/constants/voltage_profiles';

/**
 * Warning/danger thresholds of a sensor (catalog, UI step 8 leftovers). Pure domain.
 * Inclusive limits: v >= dangerHigh or v <= dangerLow → red; v >= warnHigh or v <= warnLow → amber.
 * Each limit is optional (e.g. coolant only has high ones). Criteria: docs/CATALOG_THRESHOLDS.md.
 */
export interface ThresholdBands {
  readonly dangerLow?: number;
  readonly warnLow?: number;
  readonly warnHigh?: number;
  readonly dangerHigh?: number;
}

export function hasAnyBound(b: ThresholdBands): boolean {
  return [b.dangerLow, b.warnLow, b.warnHigh, b.dangerHigh].some((x) => x !== undefined);
}

/** Status of a reading. No thresholds or non-finite value → grey (No disponible), never green. */
export function classifyBands(v: number, b: ThresholdBands | null | undefined): Traffic {
  if (!b || !hasAnyBound(b) || !Number.isFinite(v)) return 'grey';
  if ((b.dangerHigh !== undefined && v >= b.dangerHigh) || (b.dangerLow !== undefined && v <= b.dangerLow)) return 'red';
  if ((b.warnHigh !== undefined && v >= b.warnHigh) || (b.warnLow !== undefined && v <= b.warnLow)) return 'amber';
  return 'green';
}

/**
 * PID 42 (control module voltage) according to the chosen charging profile (Audit P1-5). A single band
 * for engine stopped and running: the low warning is the lower of rest and charge (12.2 V with a smart
 * alternator, which drops on purpose when cruising) and the high one is the normal charging ceiling.
 */
export function voltageBands(p: VoltageProfile): Required<ThresholdBands> {
  return {
    dangerLow: Math.min(p.restAmber, p.lowVoltage),
    warnLow: Math.min(p.restGreen, p.chargeGreenMin),
    warnHigh: p.chargeGreenMax,
    dangerHigh: p.highVoltage
  };
}
