import { create } from 'zustand';
import { logInfo } from '@/lib/logger';

/**
 * SPEC 0060 — «Modo copiloto». In memory only: off at app start, and
 * `connectWithStages` resets it on every connection the user starts. The
 * supervisor's silent reconnection after a BLE cut keeps it.
 */
interface CopilotState {
  readonly enabled: boolean;
  toggle: () => void;
  reset: () => void;
}

export const useCopilotStore = create<CopilotState>((set, get) => ({
  enabled: false,
  toggle: () => {
    const enabled = !get().enabled;
    logInfo('copilot', enabled ? 'copilot mode on' : 'copilot mode off');
    set({ enabled });
  },
  reset: () => {
    if (!get().enabled) return;
    logInfo('copilot', 'copilot mode reset on new connection');
    set({ enabled: false });
  }
}));

export const useCopilotMode = (): boolean => useCopilotStore((s) => s.enabled);
