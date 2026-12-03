import { InvalidDiscoveredCodeError } from '@/core/exceptions/parse_error';

export type CodeKind = 'PID' | 'DID';

export type CodeStatus =
  | 'SUPPORTED'
  | 'NOT_SUPPORTED'
  | 'LOCKED'
  | 'NEGATIVE'
  | 'INCONCLUSIVE';

export interface DiscoveredCodeProps {
  kind: CodeKind;
  id: string; // hex, uppercase, no 0x. e.g. '0C' (PID), '0093' (DID)
  ecuAddress: string; // e.g. '7E0'
  status: CodeStatus;
  payloadLength?: number; // ONLY when status === 'SUPPORTED'
  sampleBytes?: number[]; // ONLY when status === 'SUPPORTED'
  nrc?: number; // ONLY when status === 'NEGATIVE' | 'LOCKED'
}

const HEX_PATTERN = /^[0-9A-F]+$/;
const VALID_KINDS: readonly CodeKind[] = ['PID', 'DID'];
const VALID_STATUSES: readonly CodeStatus[] = [
  'SUPPORTED',
  'NOT_SUPPORTED',
  'LOCKED',
  'NEGATIVE',
  'INCONCLUSIVE'
];

/** NRCs meaning «exists, but not in this session / not now» (SPEC 0057). */
const SESSION_NRCS: ReadonlySet<number> = new Set([0x7e, 0x7f]);
export const NRC_CONDITIONS_NOT_CORRECT = 0x22;

/** SPEC 0057: NRC 0x7E/0x7F, the code needs another diagnostic session. */
export function isSessionNrc(nrc: number | undefined): boolean {
  return nrc !== undefined && SESSION_NRCS.has(nrc);
}

/**
 * SPEC 0057: the ECU has the code but withholds it (security access, another session,
 * conditions). Single definition for the Explorer state and the extended-session retry.
 */
export function isProtectedSupport(status: CodeStatus, nrc: number | undefined): boolean {
  if (status === 'LOCKED') return true;
  return status === 'NEGATIVE' && (isSessionNrc(nrc) || nrc === NRC_CONDITIONS_NOT_CORRECT);
}

/**
 * Immutable value object representing a single discovered diagnostic code
 * (a PID or a DID) with its support status and, when supported, a sample
 * payload. Identity for merge is `kind:ecuAddress:id`.
 */
export class DiscoveredCode {
  private constructor(private readonly props: Readonly<DiscoveredCodeProps>) {}

  static create(props: DiscoveredCodeProps): DiscoveredCode {
    const normalized = DiscoveredCode.validate(props);
    return new DiscoveredCode(Object.freeze(normalized));
  }

  private static validate(props: DiscoveredCodeProps): DiscoveredCodeProps {
    DiscoveredCode.validateKind(props.kind);
    const id = DiscoveredCode.validateId(props.id);
    DiscoveredCode.validateEcuAddress(props.ecuAddress);
    DiscoveredCode.validateStatus(props.status);
    DiscoveredCode.validatePayloadCoherence(props);
    DiscoveredCode.validateNrcCoherence(props);
    // Defensive copy on the way IN too (the getter copies on the way out): otherwise
    // a caller mutating the array it passed would silently change this "immutable" VO.
    return { ...props, id, sampleBytes: props.sampleBytes ? [...props.sampleBytes] : undefined };
  }

  private static validateKind(kind: CodeKind): void {
    if (!VALID_KINDS.includes(kind)) {
      throw new InvalidDiscoveredCodeError('kind', kind);
    }
  }

  private static validateId(id: string): string {
    if (typeof id !== 'string' || id.length === 0) {
      throw new InvalidDiscoveredCodeError('id', id);
    }
    const upper = id.toUpperCase();
    if (!HEX_PATTERN.test(upper)) {
      throw new InvalidDiscoveredCodeError('id', id);
    }
    return upper;
  }

  private static validateEcuAddress(ecuAddress: string): void {
    if (typeof ecuAddress !== 'string' || ecuAddress.length === 0) {
      throw new InvalidDiscoveredCodeError('ecuAddress', ecuAddress);
    }
  }

  private static validateStatus(status: CodeStatus): void {
    if (!VALID_STATUSES.includes(status)) {
      throw new InvalidDiscoveredCodeError('status', status);
    }
  }

  private static validatePayloadCoherence(props: DiscoveredCodeProps): void {
    const { status, payloadLength, sampleBytes } = props;
    if (status === 'SUPPORTED') {
      const ok =
        typeof payloadLength === 'number' &&
        Number.isInteger(payloadLength) &&
        payloadLength >= 0 &&
        Array.isArray(sampleBytes) &&
        sampleBytes.length === payloadLength;
      if (!ok) {
        throw new InvalidDiscoveredCodeError('coherence', 'SUPPORTED requires payloadLength + matching sampleBytes');
      }
    } else if (payloadLength !== undefined || sampleBytes !== undefined) {
      throw new InvalidDiscoveredCodeError('coherence', `payloadLength/sampleBytes forbidden for status ${status}`);
    }
  }

  private static validateNrcCoherence(props: DiscoveredCodeProps): void {
    const { status, nrc } = props;
    const nrcAllowed = status === 'NEGATIVE' || status === 'LOCKED';
    if (nrcAllowed) {
      if (typeof nrc !== 'number' || !Number.isInteger(nrc) || nrc < 0 || nrc > 255) {
        throw new InvalidDiscoveredCodeError('coherence', `status ${status} requires nrc 0-255`);
      }
    } else if (nrc !== undefined) {
      throw new InvalidDiscoveredCodeError('coherence', `nrc forbidden for status ${status}`);
    }
  }

  get kind(): CodeKind {
    return this.props.kind;
  }

  get id(): string {
    return this.props.id;
  }

  get ecuAddress(): string {
    return this.props.ecuAddress;
  }

  get status(): CodeStatus {
    return this.props.status;
  }

  get payloadLength(): number | undefined {
    return this.props.payloadLength;
  }

  get sampleBytes(): number[] | undefined {
    return this.props.sampleBytes ? [...this.props.sampleBytes] : undefined;
  }

  get nrc(): number | undefined {
    return this.props.nrc;
  }

  /** identity for merge: same kind + same id + same ecuAddress */
  identityKey(): string {
    return `${this.props.kind}:${this.props.ecuAddress}:${this.props.id}`;
  }

  equals(other: DiscoveredCode): boolean {
    return (
      this.identityKey() === other.identityKey() &&
      this.props.status === other.props.status &&
      this.props.payloadLength === other.props.payloadLength &&
      this.props.nrc === other.props.nrc &&
      DiscoveredCode.sampleBytesEqual(this.props.sampleBytes, other.props.sampleBytes)
    );
  }

  private static sampleBytesEqual(a?: number[], b?: number[]): boolean {
    if (a === undefined || b === undefined) return a === b;
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }

  toJSON(): DiscoveredCodeProps {
    const out: DiscoveredCodeProps = {
      kind: this.props.kind,
      id: this.props.id,
      ecuAddress: this.props.ecuAddress,
      status: this.props.status
    };
    if (this.props.payloadLength !== undefined) out.payloadLength = this.props.payloadLength;
    if (this.props.sampleBytes !== undefined) out.sampleBytes = [...this.props.sampleBytes];
    if (this.props.nrc !== undefined) out.nrc = this.props.nrc;
    return out;
  }

  static fromJSON(raw: DiscoveredCodeProps): DiscoveredCode {
    return DiscoveredCode.create(raw);
  }
}
