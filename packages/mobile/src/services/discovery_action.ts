import { runDiscovery } from '@/services/discovery_runner';
import { useDiscoveryStore } from '@/store/discovery_store';
import { humanizeError } from '@/lib/humanize_error';
import { logWarn } from '@/lib/logger';
import { errorMeta } from '@/lib/error_meta';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';

/**
 * SPEC 0075 RF3 — starts «Detectar sensores» and mirrors it in `discovery_store` (caller of
 * `runDiscovery` only: discovery itself, and its hold on the background sweep, are unchanged).
 * A call while a discovery runs is ignored. Never throws: the error is humanized (U4).
 */
export async function startDiscovery(session: VgateStack): Promise<void> {
  const store = useDiscoveryStore;
  if (store.getState().running) return;
  store.setState({ running: true, progress: null, error: null });
  try {
    await runDiscovery(session, (progress) => store.setState({ progress }));
    store.setState((s) => ({ revision: s.revision + 1 }));
  } catch (e) {
    logWarn('discovery', 'discovery failed', errorMeta(e));
    store.setState({ error: humanizeError(e) });
  } finally {
    store.setState({ running: false });
  }
}
