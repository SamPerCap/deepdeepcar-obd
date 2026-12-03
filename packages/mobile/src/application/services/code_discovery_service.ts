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
  constructor(
    private readonly pidScanner: IObdPidScanner,
    private readonly didScanner: IUdsDidScanner,
    private readonly repository: ICodeCatalogRepository
  ) {}

  async discover(input: DiscoverInput): Promise<DiscoveryReport> {
    const ecu = input.ecuAddress ?? DEFAULT_ECU_ADDRESS;
    const opts: DiscoveryOptions = { ...DEFAULT_DISCOVERY_OPTIONS, ...input.options };
    const pidCodes = await this.scanPids(opts, ecu);
    const didCodes = await this.didScanner.scanRange(
      opts.didRange.start,
      opts.didRange.end,
      this.buildDidOpts(opts, ecu, input.onProgress)
    );
    const previous = await this.repository.load(input.vehicleId, ecu);
    const merged = mergeCodes(previous?.codes ?? [], [...pidCodes, ...didCodes]);
    const report = DiscoveryReport.create(input.vehicleId, ecu, merged);
    await this.repository.save(report);
    return report;
  }

  /**
   * SPEC 0057: the engine as `discover` (PIDs + DIDs); every other address in
   * `options.ecuAddresses` gets a presence probe and, if it answers, a DID-only
   * sweep with its own persisted report. Returns the reports of the ECUs found.
   */
  async discoverAll(input: DiscoverAllInput): Promise<DiscoveryReport[]> {
    const opts: DiscoveryOptions = { ...DEFAULT_DISCOVERY_OPTIONS, ...input.options };
    const reports = [await this.discover({ ...input, ecuAddress: DEFAULT_ECU_ADDRESS })];
    for (const ecu of opts.ecuAddresses) {
      if (ecu === DEFAULT_ECU_ADDRESS) continue;
      if (opts.signal?.aborted) break;
      if (!(await input.presence.isPresent(ecu))) continue;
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

  private buildDidOpts(
    opts: DiscoveryOptions,
    ecu: string,
    onProgress?: (p: DidScanProgress) => void
  ): DidScanOptions {
    return { delayMs: opts.delayMs, ecuAddress: ecu, signal: opts.signal, onProgress };
  }
}
