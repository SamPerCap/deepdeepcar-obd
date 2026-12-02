import { InvalidDiscoveredCodeError } from '@/core/exceptions/parse_error';
import { DiscoveredCode, DiscoveredCodeProps } from '@/core/value_objects/discovered_code';

export interface DiscoveryStats {
  scanned: number;
  supported: number;
  locked: number;
  inconclusive: number;
}

export interface DiscoveryReportProps {
  vehicleId: string;
  ecuAddress: string;
  codes: DiscoveredCodeProps[]; // serialized form of each code
  stats: DiscoveryStats;
}

/**
 * Immutable value object aggregating the codes discovered for one
 * `(vehicleId, ecuAddress)` pair. Stats are DERIVED from the codes, so a
 * tampered `stats` field in a persisted file is self-healing on load.
 */
export class DiscoveryReport {
  private constructor(
    private readonly _vehicleId: string,
    private readonly _ecuAddress: string,
    private readonly _codes: readonly DiscoveredCode[],
    private readonly _stats: Readonly<DiscoveryStats>
  ) {}

  /** stats are DERIVED from codes; caller passes only codes. */
  static create(vehicleId: string, ecuAddress: string, codes: DiscoveredCode[]): DiscoveryReport {
    if (typeof vehicleId !== 'string' || vehicleId.length === 0) {
      throw new InvalidDiscoveredCodeError('vehicleId', vehicleId);
    }
    if (typeof ecuAddress !== 'string' || ecuAddress.length === 0) {
      throw new InvalidDiscoveredCodeError('ecuAddress', ecuAddress);
    }
    const copied = [...codes];
    return new DiscoveryReport(vehicleId, ecuAddress, copied, DiscoveryReport.deriveStats(copied));
  }

  private static deriveStats(codes: readonly DiscoveredCode[]): DiscoveryStats {
    return {
      scanned: codes.length,
      supported: codes.filter((c) => c.status === 'SUPPORTED').length,
      locked: codes.filter((c) => c.status === 'LOCKED').length,
      inconclusive: codes.filter((c) => c.status === 'INCONCLUSIVE').length
    };
  }

  get vehicleId(): string {
    return this._vehicleId;
  }

  get ecuAddress(): string {
    return this._ecuAddress;
  }

  get codes(): readonly DiscoveredCode[] {
    return [...this._codes];
  }

  get stats(): DiscoveryStats {
    return { ...this._stats };
  }

  toJSON(): DiscoveryReportProps {
    return {
      vehicleId: this._vehicleId,
      ecuAddress: this._ecuAddress,
      codes: this._codes.map((c) => c.toJSON()),
      stats: { ...this._stats }
    };
  }

  static fromJSON(raw: DiscoveryReportProps): DiscoveryReport {
    const codes = raw.codes.map((c) => DiscoveredCode.fromJSON(c));
    return DiscoveryReport.create(raw.vehicleId, raw.ecuAddress, codes);
  }
}
