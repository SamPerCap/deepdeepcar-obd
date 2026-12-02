import type { Traffic } from '@/core/value_objects/traffic';
import type { VoltageProfile } from '@/core/constants/voltage_profiles';

/**
 * Umbrales de aviso/peligro de un sensor (catálogo, UI paso 8 restos). Dominio puro.
 * Límites inclusivos: v >= dangerHigh o v <= dangerLow → red; v >= warnHigh o v <= warnLow → amber.
 * Cada límite es opcional (p. ej. el refrigerante solo tiene altos). Criterios: docs/CATALOG_THRESHOLDS.md.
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

/** Estado de una lectura. Sin umbrales o valor no finito → grey (No disponible), nunca green. */
export function classifyBands(v: number, b: ThresholdBands | null | undefined): Traffic {
  if (!b || !hasAnyBound(b) || !Number.isFinite(v)) return 'grey';
  if ((b.dangerHigh !== undefined && v >= b.dangerHigh) || (b.dangerLow !== undefined && v <= b.dangerLow)) return 'red';
  if ((b.warnHigh !== undefined && v >= b.warnHigh) || (b.warnLow !== undefined && v <= b.warnLow)) return 'amber';
  return 'green';
}

/**
 * PID 42 (tensión del módulo de control) según el perfil de carga elegido (P1-5). Una sola banda
 * para motor parado y en marcha: el aviso bajo es el menor de reposo y carga (12,2 V con alternador
 * inteligente, que baja a propósito en crucero) y el alto es el techo de carga normal.
 */
export function voltageBands(p: VoltageProfile): Required<ThresholdBands> {
  return {
    dangerLow: Math.min(p.restAmber, p.lowVoltage),
    warnLow: Math.min(p.restGreen, p.chargeGreenMin),
    warnHigh: p.chargeGreenMax,
    dangerHigh: p.highVoltage
  };
}
