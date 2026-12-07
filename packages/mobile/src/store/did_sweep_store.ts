import { create } from 'zustand';
import type { SweepChunk } from '@/application/services/did_sweep_plan';

/** SPEC 0065 RF6 — progress of the exploratory DID sweep shown in «Exploración de centralitas» (memory only). */
export interface UnitSweepProgress {
  readonly done: number;
  readonly total: number;
  readonly hits: number;
  readonly currentDid: string | null;
}

/** Chunk summaries kept on screen (newest first). */
export const MAX_SWEEP_SUMMARIES = 30;

interface DidSweepState {
  running: boolean;
  units: Record<string, UnitSweepProgress>;
  summaries: string[];
  message: string | null;
  begin: (plan: readonly SweepChunk[]) => void;
  progress: (ecu: string, p: UnitSweepProgress) => void;
  addSummary: (text: string) => void;
  finish: (message: string) => void;
}

export const useDidSweepStore = create<DidSweepState>((set) => ({
  running: false,
  units: {},
  summaries: [],
  message: null,
  begin: (plan) => {
    const units: Record<string, UnitSweepProgress> = {};
    for (const c of plan) {
      const u = units[c.ecu] ?? { done: 0, total: 0, hits: 0, currentDid: null };
      units[c.ecu] = { ...u, total: u.total + c.ids.length };
    }
    set({ running: true, units, summaries: [], message: null });
  },
  progress: (ecu, p) => set((s) => ({ units: { ...s.units, [ecu]: p } })),
  addSummary: (text) => set((s) => ({ summaries: [text, ...s.summaries].slice(0, MAX_SWEEP_SUMMARIES) })),
  finish: (message) => set((s) => ({ running: false, message, units: Object.fromEntries(Object.entries(s.units).map(([k, u]) => [k, { ...u, currentDid: null }])) }))
}));
