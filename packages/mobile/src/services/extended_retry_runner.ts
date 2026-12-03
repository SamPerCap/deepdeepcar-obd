import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { UdsDidScanner } from '@/infrastructure/uds_did_scanner';
import { retryInExtendedSession, type EcuRetryResult } from '@/application/services/extended_session_retry';
import { DEFAULT_DISCOVERY_OPTIONS } from '@/config/discovery_options';
import { loadDiscoveryReports, saveDiscoveryReport } from '@/services/discovery_repository';
import { LOCAL_VEHICLE_ID, withQueuedTransport } from '@/services/discovery_runner';
import { handlerFor } from '@/services/ecu_sessions';
import { enqueueTransportOp, KEEP_ALIVE_RUNNER } from '@/services/sensor_reader';
import { logInfo } from '@/lib/logger';

/**
 * SPEC 0057 — «Reintentar en sesión extendida» over the live session. Every bus
 * access is ONE mutex operation: the 10 03 of each ECU (interactive priority) and
 * each re-probed DID (via the queued connector). Nothing here runs inside another
 * operation, so the ECU sessions' TesterPresent (alert priority) gets in between
 * and keeps them open. Never sends SecurityAccess (0x27).
 */
export async function runExtendedRetry(session: VgateStack, signal?: AbortSignal): Promise<EcuRetryResult[]> {
  const didScanner = new UdsDidScanner(withQueuedTransport(session.connector, 'send'));
  const results = await retryInExtendedSession(
    {
      loadReports: loadDiscoveryReports,
      save: saveDiscoveryReport,
      openExtendedSession: (ecu) =>
        enqueueTransportOp(() => handlerFor(session, ecu, KEEP_ALIVE_RUNNER).retryExtendedSession(), 'interactive'),
      scannerFor: () => didScanner,
      delayMs: DEFAULT_DISCOVERY_OPTIONS.delayMs,
      signal
    },
    LOCAL_VEHICLE_ID
  );
  logInfo('extended_retry', 'extended-session retry finished', {
    ecus: results.map((r) => ({ ecu: r.ecuAddress, rejected: r.sessionRejected, retried: r.retried, promoted: r.promoted.length }))
  });
  return results;
}
