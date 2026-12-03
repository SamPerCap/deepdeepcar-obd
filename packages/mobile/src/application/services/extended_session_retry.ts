import type { IUdsDidScanner } from '@/core/interfaces/uds_did_scanner';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import { isProtectedSupport, type DiscoveredCode } from '@/core/value_objects/discovered_code';
import { mergeCodes } from '@/application/services/code_merge';

/**
 * SPEC 0057 — «Reintentar en sesión extendida». Ports only (DIP): the runner wires
 * them over the transport mutex. Every port call is one transport operation; this
 * service never holds the mutex across calls, so TesterPresent and live reads interleave.
 */
export interface ExtendedRetryPorts {
  /** Every persisted discovery report of the vehicle (one per ECU). */
  loadReports(vehicleId: string): Promise<readonly DiscoveryReport[]>;
  save(report: DiscoveryReport): Promise<void>;
  /** Fresh 10 03 attempt on that ECU; false = the ECU rejects the extended session. */
  openExtendedSession(ecuAddress: string): Promise<boolean>;
  scannerFor(ecuAddress: string): IUdsDidScanner;
  delayMs: number;
  signal?: AbortSignal;
}

export interface EcuRetryResult {
  readonly ecuAddress: string;
  /** The ECU refused 10 03: nothing was re-probed. */
  readonly sessionRejected: boolean;
  readonly retried: number;
  /** DIDs (4-hex) that answered and are now SUPPORTED. */
  readonly promoted: readonly string[];
  /** Protected DIDs left after the retry (same definition as the Explorer's «Protegidos»). */
  readonly stillProtected: number;
}

const isRetryable = (c: DiscoveredCode): boolean => c.kind === 'DID' && isProtectedSupport(c.status, c.nrc);

/**
 * DIDs of a report worth re-probing in the extended session: the protected ones
 * (LOCKED, NRC 0x7F/0x7E/0x22). NOT_SUPPORTED (0x31) and other rejections are out of scope.
 */
export function retryableDidIds(report: DiscoveryReport): number[] {
  return report.codes.filter(isRetryable).map((c) => parseInt(c.id, 16));
}

async function retryEcu(ports: ExtendedRetryPorts, report: DiscoveryReport, ids: number[]): Promise<EcuRetryResult> {
  const ecuAddress = report.ecuAddress;
  if (!(await ports.openExtendedSession(ecuAddress))) {
    return { ecuAddress, sessionRejected: true, retried: 0, promoted: [], stillProtected: ids.length };
  }
  const fresh = await ports.scannerFor(ecuAddress).scanIds(ids, { delayMs: ports.delayMs, ecuAddress, signal: ports.signal });
  const merged = mergeCodes(report.codes, fresh);
  await ports.save(DiscoveryReport.create(report.vehicleId, ecuAddress, merged));
  return {
    ecuAddress,
    sessionRejected: false,
    retried: fresh.length,
    promoted: fresh.filter((c) => c.status === 'SUPPORTED').map((c) => c.id),
    stillProtected: merged.filter(isRetryable).length
  };
}

/** Re-probes the protected DIDs of every ECU in its extended session. ECUs with nothing to retry are skipped. */
export async function retryInExtendedSession(ports: ExtendedRetryPorts, vehicleId: string): Promise<EcuRetryResult[]> {
  const results: EcuRetryResult[] = [];
  for (const report of await ports.loadReports(vehicleId)) {
    if (ports.signal?.aborted) break;
    const ids = retryableDidIds(report);
    if (ids.length === 0) continue;
    results.push(await retryEcu(ports, report, ids));
  }
  return results;
}
