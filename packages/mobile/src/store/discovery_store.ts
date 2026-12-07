import { create } from 'zustand';
import type { DidScanProgress } from '@/core/interfaces/uds_did_scanner';

/**
 * SPEC 0075 RF3 — state of the sensor discovery outside any screen, so switching a segment or
 * a tab while it runs does not lose its progress, and the DID sweep can see it is running.
 * `revision` grows after each successful run (screens reload their reports on change).
 */
export interface DiscoveryState {
  running: boolean;
  progress: DidScanProgress | null;
  error: string | null;
  revision: number;
}

export const useDiscoveryStore = create<DiscoveryState>(() => ({ running: false, progress: null, error: null, revision: 0 }));

export function resetDiscoveryStoreForTests(): void {
  useDiscoveryStore.setState({ running: false, progress: null, error: null, revision: 0 });
}
