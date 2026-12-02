import { create } from 'zustand';
import type { FiredAlert } from '@/application/services/alert_engine';

/**
 * Auditoría P1-18 — alertas visibles dentro de la app (además de la notificación
 * del sistema, que puede estar denegada). Una entrada por id de regla: si la
 * misma alerta se repite, sustituye a la anterior en lugar de apilarse.
 */
export interface InAppAlert extends FiredAlert {
  readonly at: number;
}

interface AlertState {
  readonly alerts: readonly InAppAlert[];
  push: (alert: FiredAlert, at: number) => void;
  dismiss: (id: string) => void;
  clear: () => void;
}

const RANK = { critical: 0, warning: 1, info: 2 } as const;

export const useAlertStore = create<AlertState>((set) => ({
  alerts: [],
  push: (alert, at) =>
    set((s) => ({
      alerts: [...s.alerts.filter((a) => a.id !== alert.id), { ...alert, at }].sort(
        (a, b) => RANK[a.level] - RANK[b.level] || b.at - a.at
      )
    })),
  dismiss: (id) => set((s) => ({ alerts: s.alerts.filter((a) => a.id !== id) })),
  clear: () => set({ alerts: [] })
}));
