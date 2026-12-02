import { ProtocolError } from '@/core/exceptions/protocol_error';

/**
 * Immutable value object representing a parsed UDS (ISO 14229) response.
 * `parse()` distinguishes negative responses (0x7F SID NRC) from positive
 * ones. A negative response is a valid VO state — it does not throw; the
 * decision to raise a domain error belongs to the UDS handler.
 */
export class UDSResponse {
  private constructor(
    private readonly _serviceId: number,
    private readonly _dataBytes: Buffer,
    private readonly _isNegative: boolean,
    private readonly _requestedServiceId: number | null,
    private readonly _errorCode: number | null
  ) {}

  static parse(raw: Buffer): UDSResponse {
    if (!raw || raw.length === 0) {
      throw new ProtocolError('UDS response is empty.');
    }
    if (raw[0] === 0x7f) {
      if (raw.length < 3) {
        throw new ProtocolError('Malformed UDS negative response (expected 3 bytes: 7F SID NRC).');
      }
      return new UDSResponse(0x7f, Buffer.alloc(0), true, raw[1], raw[2]);
    }
    return new UDSResponse(raw[0], Buffer.from(raw.subarray(1)), false, null, null);
  }

  get serviceId(): number {
    return this._serviceId;
  }

  get dataBytes(): Buffer {
    return this._dataBytes;
  }

  get isNegative(): boolean {
    return this._isNegative;
  }

  get requestedServiceId(): number | null {
    return this._requestedServiceId;
  }

  get errorCode(): number | null {
    return this._errorCode;
  }
}
