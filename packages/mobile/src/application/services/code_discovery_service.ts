import { IObdPidScanner } from '@/core/interfaces/obd_pid_scanner';
import {
  DidScanOptions,
  DidScanProgress,
  IUdsDidScanner
} from '@/core/interfaces/uds_did_scanner';
import { ICodeCatalogRepository } from '@/core/interfaces/code_catalog_repository';
import type { IEcuPresenceProbe } from '@/core/interfaces/ecu_presence_probe';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { mergeCodes } from '@/application/services/code_merge';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import { DiscoveryOptions, DEFAULT_DISCOVERY_OPTIONS } from '@/config/discovery_options';
import { AdapterUnsupportedError } from '@/core/exceptions/adapter_unsupported_error';
import { isEngineFamily } from '@/core/constants/ecu_names';
import { logInfo } from '@/lib/logger';
import { errorMeta } from '@/lib/error_meta';

const DEFAULT_ECU_ADDRESS = '7E0';

export interface DiscoverInput {
  vehicleId: string;
  ecuAddress?: string; // default '7E0'
  options?: Partial<DiscoveryOptions>;
  onProgress?: (p: DidScanProgress) => void;
}

/** SPEC 0057: multi-ECU discovery ports. */
export interface DiscoverAllInput extends Omit<DiscoverInput, 'ecuAddress'> {
  presence: IEcuPresenceProbe;
  /** DID scanner addressed to that ECU (already serialised by the caller). */
  scannerFor: (ecuAddress: string) => IUdsDidScanner;
}

/**
 * Orchestrates code discovery: optional PID scan → DID range scan → merge
 * with the previously persisted catalog (conservative status-priority
 * merge, never downgrading SUPPORTED) → persist → return. Depends only on
 * the three core interfaces (DIP); never constructs concretes.
 */
export class CodeDiscoveryService {
  /**
   * @param engineCatalogDids SPEC 0059: DIDs of the bundled catalog (OBDb, VAG curated) that are
   *   probed on the ENGINE on top of `didRange`; the ones inside the range are not probed twice.
   *   Other ECUs never get them (a DID number means something else on another ECU).
   * @param unitCatalogDids SPEC 0062 RF4: per gateway-routed unit ('714'), the only DIDs probed there
   *   when it is present (its own catalog entries; no range sweep).
   */
  constructor(
    private readonly pidScanner: IObdPidScanner,
    private readonly didScanner: IUdsDidScanner,
    private readonly repository: ICodeCatalogRepository,
    private readonly engineCatalogDids: readonly number[] = [],
    private readonly unitCatalogDids: Readonly<Record<string, readonly number[]>> = {}
  ) {}

  async discover(input: DiscoverInput): Promise<DiscoveryReport> {
    const ecu = input.ecuAddress ?? DEFAULT_ECU_ADDRESS;
    const opts: DiscoveryOptions = { ...DEFAULT_DISCOVERY_OPTIONS, ...input.options };
    const pidCodes = await this.scanPids(opts, ecu);
    const extraDids = this.catalogDidsOutsideRange(opts, ecu);
    const rangeSize = opts.didRange.end - opts.didRange.start + 1;
    const didCodes = await this.didScanner.scanRange(
      opts.didRange.start,
      opts.didRange.end,
      this.buildDidOpts(opts, ecu, extraDids.length > 0 ? offsetProgress(input.onProgress, 0, 0, extraDids.length) : input.onProgress)
    );
    const catalogCodes =
      extraDids.length > 0 && !opts.signal?.aborted
        ? await this.didScanner.scanIds(
            extraDids,
            this.buildDidOpts(opts, ecu, offsetProgress(input.onProgress, rangeSize, countFound(didCodes), 0))
          )
        : [];
    const previous = await this.repository.load(input.vehicleId, ecu);
    const merged = mergeCodes(previous?.codes ?? [], [...pidCodes, ...didCodes, ...catalogCodes]);
    const report = DiscoveryReport.create(input.vehicleId, ecu, merged);
    await this.repository.save(report);
    return report;
  }

  /**
   * SPEC 0057: the engine as `discover` (PIDs + DIDs); every other address in
   * `options.ecuAddresses` gets a presence probe and, if it answers, a DID-only
   * sweep with its own persisted report. Returns the reports of the ECUs found.
   * SPEC 0061: a present gateway-routed unit (non-7Ex) gets a persisted report WITHOUT a DID
   * sweep (its previous codes kept); a unit the adapter cannot address is skipped with a log line.
   * SPEC 0062 RF4: that report also probes the unit's own catalog DIDs, merged with what it had.
   */
  async discoverAll(input: DiscoverAllInput): Promise<DiscoveryReport[]> {
    const opts: DiscoveryOptions = { ...DEFAULT_DISCOVERY_OPTIONS, ...input.options };
    const reports = [await this.discover({ ...input, ecuAddress: DEFAULT_ECU_ADDRESS })];
    for (const ecu of opts.ecuAddresses) {
      if (ecu === DEFAULT_ECU_ADDRESS) continue;
      if (opts.signal?.aborted) break;
      if (!(await this.isPresent(input.presence, ecu))) continue;
      if (!isEngineFamily(ecu)) {
        reports.push(await this.discoverUnit(input, opts, ecu));
        continue;
      }
      const service = new CodeDiscoveryService(this.pidScanner, input.scannerFor(ecu), this.repository);
      const onProgress = input.onProgress;
      reports.push(
        await service.discover({
          vehicleId: input.vehicleId,
          ecuAddress: ecu,
          options: { ...input.options, includePidScan: false },
          onProgress: onProgress ? (p) => onProgress({ ...p, ecuAddress: ecu }) : undefined
        })
      );
    }
    return reports;
  }

  private async isPresent(presence: IEcuPresenceProbe, ecu: string): Promise<boolean> {
    try {
      return await presence.isPresent(ecu);
    } catch (error) {
      if (!(error instanceof AdapterUnsupportedError)) throw error;
      logInfo('discovery', 'unit skipped: the adapter cannot address it', { ecu, ...errorMeta(error) });
      return false;
    }
  }

  /**
   * SPEC 0061 RF4 + 0062 RF4: a present gateway unit's report = previous codes merged (never
   * downgraded) with a probe of its catalog DIDs (a DID whose answer the adapter cannot carry is
   * INCONCLUSIVE, see UdsDidScanner).
   */
  private async discoverUnit(input: DiscoverAllInput, opts: DiscoveryOptions, ecu: string): Promise<DiscoveryReport> {
    const ids = [...new Set(this.unitCatalogDids[ecu] ?? [])].sort((a, b) => a - b);
    const onProgress = input.onProgress;
    const probed =
      ids.length > 0 && !opts.signal?.aborted
        ? await input.scannerFor(ecu).scanIds(ids, this.buildDidOpts(opts, ecu, onProgress ? (p) => onProgress({ ...p, ecuAddress: ecu }) : undefined))
        : [];
    const previous = await this.repository.load(input.vehicleId, ecu);
    const report = DiscoveryReport.create(input.vehicleId, ecu, mergeCodes(previous?.codes ?? [], probed));
    await this.repository.save(report);
    return report;
  }

  private async scanPids(opts: DiscoveryOptions, ecu: string): Promise<DiscoveredCode[]> {
    if (!opts.includePidScan) return [];
    const pids = await this.pidScanner.scanSupportedPids(opts.signal);
    return pids.map((p) =>
      DiscoveredCode.create({
        kind: 'PID',
        id: p.toString(16).toUpperCase().padStart(2, '0'),
        ecuAddress: ecu,
        status: 'SUPPORTED',
        payloadLength: 0,
        sampleBytes: []
      })
    );
  }

  private catalogDidsOutsideRange(opts: DiscoveryOptions, ecu: string): number[] {
    if (ecu !== DEFAULT_ECU_ADDRESS) return [];
    const { start, end } = opts.didRange;
    return [...new Set(this.engineCatalogDids)].filter((did) => did < start || did > end).sort((a, b) => a - b);
  }

  private buildDidOpts(
    opts: DiscoveryOptions,
    ecu: string,
    onProgress?: (p: DidScanProgress) => void
  ): DidScanOptions {
    return { delayMs: opts.delayMs, ecuAddress: ecu, signal: opts.signal, onProgress };
  }
}

function countFound(codes: readonly DiscoveredCode[]): number {
  return codes.filter((c) => c.status === 'SUPPORTED').length;
}

/**
 * SPEC 0059: the range sweep and the catalog-DID probe report as ONE sweep: `scanned`/`found`
 * shifted by what the earlier phase did, `total` grown by what the later phase will do.
 */
function offsetProgress(
  onProgress: ((p: DidScanProgress) => void) | undefined,
  scannedBefore: number,
  foundBefore: number,
  remainingAfter: number
): ((p: DidScanProgress) => void) | undefined {
  if (!onProgress) return undefined;
  return (p) =>
    onProgress({
      ...p,
      scanned: p.scanned + scannedBefore,
      total: p.total + scannedBefore + remainingAfter,
      found: p.found + foundBefore
    });
}
