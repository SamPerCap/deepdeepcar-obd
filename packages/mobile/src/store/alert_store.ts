import { create } from 'zustand';
import type { FiredAlert } from '@/application/services/alert_engine';

/**
 * Audit P1-18 — alerts visible inside the app (in addition to the system
 * notification, which may be denied). One entry per rule id: if the
 * same alert repeats, it replaces the previous one instead of stacking.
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
