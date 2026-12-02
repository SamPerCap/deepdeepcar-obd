import { colors } from '@/theme/tokens';
import type { AlertLevel } from '@/application/services/alert_engine';
import type { StatusBadge } from '@/lib/status_badge';

/** Auditoría P1-18 — alerta dentro de la app: qué hacer y vibración por nivel. */
export function alertAdvice(level: AlertLevel): string {
  if (level === 'critical') return 'Para en cuanto sea seguro y apaga el motor.';
  if (level === 'warning') return 'Puedes seguir con precaución; revísalo pronto en un taller.';
  return 'Solo informativo.';
}

export const ALERT_VIBRATION: Readonly<Record<AlertLevel, number[]>> = {
  critical: [0, 600, 200, 600, 200, 600],
  warning: [0, 400, 200, 400],
  info: [0, 150]
};

const BADGES: Readonly<Record<AlertLevel, StatusBadge>> = {
  critical: { word: 'Peligro', icon: '✕', color: colors.danger },
  warning: { word: 'Aviso', icon: '!', color: colors.warn },
  info: { word: 'Info', icon: 'i', color: colors.accent }
};
export const alertBadge = (l: AlertLevel): StatusBadge => BADGES[l];
