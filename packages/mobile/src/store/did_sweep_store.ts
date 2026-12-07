import { create } from 'zustand';
import type { SweepChunk, SweepProgress } from '@/application/services/did_sweep_plan';

/** SPEC 0065 RF6 — progress of the exploratory DID sweep shown in «Exploración de centralitas» (memory only). */
export interface UnitSweepProgress {
  readonly done: number;
  readonly total: number;
  readonly hits: number;
  readonly currentDid: string | null;
}

/** Chunk summaries kept on screen (newest first). */
export const MAX_SWEEP_SUMMARIES = 30;

/** SPEC 0071 RF6: stored state the progress view needs (reloaded after every chunk and run). */
export interface SweepOverview {
  readonly present: readonly string[];
  readonly progress: readonly SweepProgress[];
  readonly hits: readonly { readonly ecu: string; readonly did: string; readonly hex: string; readonly session: '01' | '03' }[];
  readonly order: readonly string[];
  readonly enabled: boolean;
}

/** SPEC 0071 RF3: why the background sweep is not running (null = nothing to say). */
export type SweepPauseReason = 'user' | 'discovery' | 'silent' | 'link' | 'disabled' | null;

interface DidSweepState {
  running: boolean;
  /** Unit being swept right now (SPEC 0071). */
  runningEcu: string | null;
  overview: SweepOverview | null;
  pauseReason: SweepPauseReason;
  setOverview: (o: SweepOverview) => void;
  setPauseReason: (r: SweepPauseReason) => void;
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
  runningEcu: null,
  overview: null,
  pauseReason: null,
  setOverview: (overview) => set({ overview }),
  setPauseReason: (pauseReason) => set({ pauseReason }),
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
  progress: (ecu, p) => set((s) => ({ units: { ...s.units, [ecu]: p }, runningEcu: ecu })),
  addSummary: (text) => set((s) => ({ summaries: [text, ...s.summaries].slice(0, MAX_SWEEP_SUMMARIES) })),
  finish: (message) => set((s) => ({ running: false, runningEcu: null, message, units: Object.fromEntries(Object.entries(s.units).map(([k, u]) => [k, { ...u, currentDid: null }])) }))
}));
