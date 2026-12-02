import { colors } from '@/theme/tokens';
import type { DtcSeverity } from '@/infrastructure/dtc_catalog_loader';
import type { Traffic } from '@/lib/health_view';

/**
 * Audit U6: a state is communicated with word + icon + color, never with color alone.
 * UI step 5b: four states across the app: Correcto, Revisar, Problema and No disponible.
 */
export interface StatusBadge {
  readonly word: string;
  /** Text glyph (not emoji): distinguishable without color. */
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

/** Text read by TalkBack for a state row. */
export function statusA11yLabel(badge: StatusBadge, label: string, detail?: string): string {
  return [badge.word, label, detail].filter((x): x is string => Boolean(x)).join('. ');
}
