/**
 * Audit P1-5 — voltage thresholds by charging system type (pure domain).
 *
 * UNVERIFIED DOUBT: the 1.0 TSI (EA211) of the Ibiza 6F has a smart alternator
 * (energy management): when cruising it drops to ~12.3-12.8 V on purpose and charges in bursts
 * on overrun. The `smart_alternator` profile values are indicative, not measured
 * on the car; also PID 42 is the control module voltage, not the terminal voltage.
 * It is chosen in Settings > Advanced options; if the first real test contradicts them,
 * they are adjusted here (see `.claude/ARCHITECTURE_REVIEW.md`).
 */

export type VoltageProfileId = 'conventional' | 'smart_alternator';

export interface VoltageProfile {
  readonly id: VoltageProfileId;
  readonly label: string;
  readonly description: string;
  /** Resting battery (engine stopped), median. */
  readonly restGreen: number;
  readonly restAmber: number;
  /** Charging with the engine running. */
  readonly chargeGreenMin: number;
  readonly chargeGreenMax: number;
  readonly chargeAmberMin: number;
  readonly chargeAmberMax: number;
  /** 'median' if the charging voltage is stable; 'sustainedMax' if the alternator charges in bursts. */
  readonly chargeStatistic: 'median' | 'sustainedMax';
  /** Live alert: low voltage sustained for lowVoltageHoldMs with the engine running. */
  readonly lowVoltage: number;
  readonly lowVoltageClear: number;
  readonly lowVoltageHoldMs: number;
  readonly highVoltage: number;
  readonly highVoltageClear: number;
}

export const VOLTAGE_PROFILES: Readonly<Record<VoltageProfileId, VoltageProfile>> = {
  conventional: {
    id: 'conventional',
    label: 'Alternador convencional',
    description: 'Carga fija de 13,5-14,8 V con el motor en marcha (coches sin gestión de energía).',
    restGreen: 12.4,
    restAmber: 12.0,
    chargeGreenMin: 13.5,
    chargeGreenMax: 14.8,
    chargeAmberMin: 13.0,
    chargeAmberMax: 15.0,
    chargeStatistic: 'median',
    lowVoltage: 12.0,
    lowVoltageClear: 12.8,
    lowVoltageHoldMs: 10_000,
    highVoltage: 15.2,
    highVoltageClear: 14.8
  },
  smart_alternator: {
    id: 'smart_alternator',
    label: 'Alternador inteligente',
    description: 'Baja a ~12,3-12,8 V en crucero y carga en retención (TSI y coches con start-stop). Valores sin verificar en el coche.',
    restGreen: 12.4,
    restAmber: 12.0,
    chargeGreenMin: 12.2,
    chargeGreenMax: 15.0,
    chargeAmberMin: 11.8,
    chargeAmberMax: 15.5,
    chargeStatistic: 'sustainedMax',
    lowVoltage: 11.8,
    lowVoltageClear: 12.3,
    lowVoltageHoldMs: 30_000,
    highVoltage: 15.6,
    highVoltageClear: 15.0
  }
};

/** The reference car is a 1.0 TSI: smart alternator by default (unverified). */
export const DEFAULT_VOLTAGE_PROFILE_ID: VoltageProfileId = 'smart_alternator';

export function isVoltageProfileId(x: unknown): x is VoltageProfileId {
  return x === 'conventional' || x === 'smart_alternator';
}

/** Highest level held over `n` consecutive samples (maximum of the minimums of each window). null if there are fewer than n. */
export function sustainedMax(values: readonly number[], n: number): number | null {
  if (values.length < n || n < 1) return null;
  let best = -Infinity;
  for (let i = 0; i + n <= values.length; i++) best = Math.max(best, Math.min(...values.slice(i, i + n)));
  return best;
}
