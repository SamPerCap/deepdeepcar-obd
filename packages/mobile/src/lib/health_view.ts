import type { Traffic } from '@/core/value_objects/traffic';
import { colors } from '@/theme/tokens';
import type { DtcSeverity } from '@/infrastructure/dtc_catalog_loader';

/** SPEC 0046 — textos de la UI de salud (lógica de presentación pura). */
export const DTC_DISCLAIMER =
  'La gravedad es una orientación de DeepDeepCar, no un diagnóstico profesional. Ante cualquier duda, consulta a un taller. ' +
  'Esta app solo lee: no borra averías.';

export const SEVERITY_LABEL: Readonly<Record<DtcSeverity, string>> = {
  high: 'Grave: conviene no circular hasta revisarlo',
  medium: 'Moderada: revisar pronto',
  low: 'Leve: revisar en el próximo mantenimiento',
  unknown: 'Gravedad desconocida'
};

export const SEVERITY_COLOR: Readonly<Record<DtcSeverity, string>> = {
  high: colors.danger,
  medium: colors.warn,
  low: colors.success,
  unknown: colors.muted
};

/** Semáforo genérico usado por 0047-0049; el tipo vive en el dominio (P1-10), se reexporta para la UI. */
export type { Traffic };
export const TRAFFIC_COLOR: Readonly<Record<Traffic, string>> = {
  green: colors.success,
  amber: colors.warn,
  red: colors.danger,
  grey: colors.muted
};

export const VERDICT_LABEL: Readonly<Record<Traffic, string>> = {
  green: 'Todo en orden',
  amber: 'Revisar antes de ir',
  red: 'Problema detectado',
  grey: 'No disponible: faltan datos para confirmarlo'
};

/** Formatea un valor numérico con unidad para listas (máx 2 decimales). */
export function formatValue(value: number, unit: string): string {
  const rounded = Math.round(value * 100) / 100;
  return unit ? `${rounded} ${unit}` : String(rounded);
}
