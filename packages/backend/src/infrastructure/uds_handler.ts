import { inject, injectable, unmanaged } from 'inversify';
import { IProtocolHandler } from '@/core/interfaces/protocol_handler';
import { IDeviceConnector } from '@/core/interfaces/device_connector';
import { DidCodec } from '@/core/interfaces/did_codec';
import { DiagnosticIdentifier } from '@/core/value_objects/diagnostic_identifier';
import { UDSResponse } from '@/core/value_objects/uds_response';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import {
  SessionNotOpenError,
  UDSNegativeResponseError,
  UnexpectedResponseError
} from '@/core/exceptions/uds_error';
import {
  UDS_SERVICE,
  UDS_SESSION_SUBFUNCTION,
  UDS_POSITIVE_RESPONSE
} from '@/infrastructure/uds_constants';
import { TYPES } from '@/di_types';

export interface UDSHandlerOptions {
  timeoutMs: number;
  maxAttempts: number; // total attempts (1 original + retries); 2 => 1 retry
  retryDelayMs: number;
}

export const DEFAULT_UDS_OPTIONS: UDSHandlerOptions = {
  timeoutMs: 1000,
  maxAttempts: 2,
  retryDelayMs: 100
};

/**
 * UDS (ISO 14229) protocol handler. Manages diagnostic session lifecycle
 * and ReadDataByIdentifier over an injected IDeviceConnector (DIP). Adds
 * per-command timeout (RF6) and retry-on-timeout (RF7).
 */
@injectable()
export class UDSHandler implements IProtocolHandler {
  private sessionOpen = false;

  constructor(
    @inject(TYPES.DeviceConnector) private readonly connector: IDeviceConnector,
    @inject(TYPES.DidCodec) private readonly codec: DidCodec,
    // @unmanaged(): plain options object, not container-managed — Inversify
    // skips it and the TS default kicks in (direct construction in tests
    // can still pass explicit options).
    @unmanaged() private readonly options: UDSHandlerOptions = DEFAULT_UDS_OPTIONS
  ) {}

  async openSession(sessionType: 'extended' | 'standard'): Promise<void> {
    const subfunction = UDS_SESSION_SUBFUNCTION[sessionType];
    const request = Buffer.from([UDS_SERVICE.DIAGNOSTIC_SESSION_CONTROL, subfunction]);
    const response = await this.exchange(request, 'openSession');
    this.assertPositive(response, UDS_POSITIVE_RESPONSE.DIAGNOSTIC_SESSION_CONTROL);
    this.sessionOpen = true;
  }

  async readDataByIdentifier(did: string): Promise<Buffer> {
    if (!this.sessionOpen) throw new SessionNotOpenError();
    DiagnosticIdentifier.create(did); // validates format; throws InvalidDiagnosticIdentifierError
    const didBytes = this.codec.encode(did);
    const request = Buffer.concat([Buffer.from([UDS_SERVICE.READ_DATA_BY_IDENTIFIER]), didBytes]);
    const raw = await this.withRetry(() => this.sendWithTimeout(request, 'readDataByIdentifier'));
    const response = UDSResponse.parse(raw);
    this.assertPositive(response, UDS_POSITIVE_RESPONSE.READ_DATA_BY_IDENTIFIER);
    this.assertEcho(raw, didBytes);
    return Buffer.from(raw.subarray(3));
  }

  async closeSession(): Promise<void> {
    if (!this.sessionOpen) return;
    const request = Buffer.from([
      UDS_SERVICE.DIAGNOSTIC_SESSION_CONTROL,
      UDS_SESSION_SUBFUNCTION.standard
    ]);
    try {
      const response = await this.exchange(request, 'closeSession');
      this.assertPositive(response, UDS_POSITIVE_RESPONSE.DIAGNOSTIC_SESSION_CONTROL);
    } finally {
      this.sessionOpen = false;
    }
  }

  // --- private helpers (each <=20 lines) ---
  private async exchange(request: Buffer, op: string): Promise<UDSResponse> {
    const raw = await this.withRetry(() => this.sendWithTimeout(request, op));
    return UDSResponse.parse(raw);
  }

  private assertPositive(response: UDSResponse, expectedServiceId: number): void {
    if (response.isNegative) {
      throw new UDSNegativeResponseError(response.requestedServiceId ?? 0, response.errorCode ?? 0);
    }
    if (response.serviceId !== expectedServiceId) {
      throw new UnexpectedResponseError(
        `Expected UDS service 0x${expectedServiceId.toString(16)}, got 0x${response.serviceId.toString(16)}.`
      );
    }
  }

  private assertEcho(raw: Buffer, didBytes: Buffer): void {
    if (raw.length < 3 || raw[1] !== didBytes[0] || raw[2] !== didBytes[1]) {
      throw new UnexpectedResponseError('UDS response DID echo does not match requested DID.');
    }
  }

  private async withRetry<T>(fn: () => Promise<T>): Promise<T> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= this.options.maxAttempts; attempt++) {
      try {
        return await fn();
      } catch (error) {
        lastError = error;
        if (!(error instanceof TimeoutError) || attempt === this.options.maxAttempts) throw error;
        await sleep(this.options.retryDelayMs);
      }
    }
    throw lastError;
  }

  private sendWithTimeout(request: Buffer, op: string): Promise<Buffer> {
    return new Promise<Buffer>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new TimeoutError(this.options.timeoutMs, op)),
        this.options.timeoutMs
      );
      this.connector
        .send(request)
        .then((data) => {
          clearTimeout(timer);
          resolve(data);
        })
        .catch((error) => {
          clearTimeout(timer);
          reject(error);
        });
    });
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
