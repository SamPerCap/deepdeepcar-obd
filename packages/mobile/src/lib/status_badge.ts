import { colors } from '@/theme/tokens';
import type { DtcSeverity } from '@/infrastructure/dtc_catalog_loader';
import type { Traffic } from '@/lib/health_view';

/**
 * Auditoría U6: un estado se comunica con palabra + icono + color, nunca solo con color.
 * UI paso 5b: cuatro estados en toda la app: Correcto, Revisar, Problema y No disponible.
 */
export interface StatusBadge {
  readonly word: string;
  /** Glifo de texto (no emoji): distinguible sin color. */
  readonly icon: string;
  readonly color: string;
}

const TRAFFIC: Readonly<Record<Traffic, StatusBadge>> = {
  green: { word: 'Correcto', icon: '✓', color: colors.success },
  amber: { word: 'Revisar', icon: '!', color: colors.warn },
  red: { word: 'Problema', icon: '✕', color: colors.danger },
  grey: { word: 'No disponible', icon: '?', color: colors.muted }
};

const SEVERITY: Readonly<Record<DtcSeverity, StatusBadge>> = {
  high: { word: 'Grave', icon: '✕', color: colors.danger },
  medium: { word: 'Moderada', icon: '!', color: colors.warn },
  low: { word: 'Leve', icon: 'i', color: colors.success },
  unknown: { word: 'Sin clasificar', icon: '?', color: colors.muted }
};

export const trafficBadge = (t: Traffic): StatusBadge => TRAFFIC[t];
export const severityBadge = (s: DtcSeverity): StatusBadge => SEVERITY[s];

/** Texto que lee TalkBack para una fila de estado. */
export function statusA11yLabel(badge: StatusBadge, label: string, detail?: string): string {
  return [badge.word, label, detail].filter((x): x is string => Boolean(x)).join('. ');
}
