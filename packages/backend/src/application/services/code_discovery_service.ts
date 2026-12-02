import { inject, injectable } from 'inversify';
import { IObdPidScanner } from '@/core/interfaces/obd_pid_scanner';
import {
  DidScanOptions,
  DidScanProgress,
  IUdsDidScanner
} from '@/core/interfaces/uds_did_scanner';
import { ICodeCatalogRepository } from '@/core/interfaces/code_catalog_repository';
import { DiscoveredCode, CodeStatus } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
import { DiscoveryOptions, DEFAULT_DISCOVERY_OPTIONS } from '@/config';
import { TYPES } from '@/di_types';

const DEFAULT_ECU_ADDRESS = '7E0';

const STATUS_PRIORITY: Readonly<Record<CodeStatus, number>> = {
  SUPPORTED: 4,
  LOCKED: 3,
  NEGATIVE: 2,
  NOT_SUPPORTED: 1,
  INCONCLUSIVE: 0
};

export interface DiscoverInput {
  vehicleId: string;
  ecuAddress?: string; // default '7E0'
  options?: Partial<DiscoveryOptions>;
  onProgress?: (p: DidScanProgress) => void;
}

/**
 * Orchestrates code discovery: optional PID scan → DID range scan → merge
 * with the previously persisted catalog (conservative status-priority
 * merge, never downgrading SUPPORTED) → persist → return. Depends only on
 * the three core interfaces (DIP); never constructs concretes.
 */
@injectable()
export class CodeDiscoveryService {
  constructor(
    @inject(TYPES.ObdPidScanner) private readonly pidScanner: IObdPidScanner,
    @inject(TYPES.UdsDidScanner) private readonly didScanner: IUdsDidScanner,
    @inject(TYPES.CodeCatalogRepository) private readonly repository: ICodeCatalogRepository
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
    const merged = this.merge(previous, [...pidCodes, ...didCodes]);
    const report = DiscoveryReport.create(input.vehicleId, ecu, merged);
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

  private buildDidOpts(
    opts: DiscoveryOptions,
    ecu: string,
    onProgress?: (p: DidScanProgress) => void
  ): DidScanOptions {
    return { delayMs: opts.delayMs, ecuAddress: ecu, signal: opts.signal, onProgress };
  }

  private merge(previous: DiscoveryReport | null, fresh: DiscoveredCode[]): DiscoveredCode[] {
    const map = new Map<string, DiscoveredCode>();
    for (const code of previous?.codes ?? []) map.set(code.identityKey(), code);
    for (const code of fresh) {
      const existing = map.get(code.identityKey());
      map.set(code.identityKey(), this.pickWinner(code, existing));
    }
    return [...map.values()];
  }

  private pickWinner(fresh: DiscoveredCode, existing?: DiscoveredCode): DiscoveredCode {
    if (!existing) return fresh;
    return STATUS_PRIORITY[fresh.status] >= STATUS_PRIORITY[existing.status] ? fresh : existing;
  }
}
