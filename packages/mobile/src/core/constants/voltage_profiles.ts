/**
 * Auditoría P1-5 — umbrales de tensión por tipo de sistema de carga (dominio puro).
 *
 * DUDA SIN VERIFICAR: el 1.0 TSI (EA211) del Ibiza 6F lleva alternador inteligente
 * (gestión de energía): en crucero baja a ~12,3-12,8 V a propósito y carga a ráfagas
 * en retención. Los valores del perfil `smart_alternator` son orientativos, no medidos
 * en el coche; además el PID 42 es la tensión del módulo de control, no la de bornes.
 * Se elige en Ajustes > Opciones avanzadas; si la primera prueba real los contradice,
 * se ajustan aquí (ver `.claude/ARCHITECTURE_REVIEW.md`).
 */

export type VoltageProfileId = 'conventional' | 'smart_alternator';

export interface VoltageProfile {
  readonly id: VoltageProfileId;
  readonly label: string;
  readonly description: string;
  /** Batería en reposo (motor parado), mediana. */
  readonly restGreen: number;
  readonly restAmber: number;
  /** Carga con el motor en marcha. */
  readonly chargeGreenMin: number;
  readonly chargeGreenMax: number;
  readonly chargeAmberMin: number;
  readonly chargeAmberMax: number;
  /** 'median' si la tensión de carga es estable; 'sustainedMax' si el alternador carga a ráfagas. */
  readonly chargeStatistic: 'median' | 'sustainedMax';
  /** Alerta en vivo: tensión baja sostenida lowVoltageHoldMs con el motor en marcha. */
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

/** El coche de referencia es un 1.0 TSI: por defecto, alternador inteligente (sin verificar). */
export const DEFAULT_VOLTAGE_PROFILE_ID: VoltageProfileId = 'smart_alternator';

export function isVoltageProfileId(x: unknown): x is VoltageProfileId {
  return x === 'conventional' || x === 'smart_alternator';
}

/** Nivel más alto mantenido durante `n` muestras seguidas (máximo de los mínimos de cada ventana). null si hay menos de n. */
export function sustainedMax(values: readonly number[], n: number): number | null {
  if (values.length < n || n < 1) return null;
  let best = -Infinity;
  for (let i = 0; i + n <= values.length; i++) best = Math.max(best, Math.min(...values.slice(i, i + n)));
  return best;
}
