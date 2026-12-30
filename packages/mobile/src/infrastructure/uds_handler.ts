import { IProtocolHandler } from '@/core/interfaces/protocol_handler';
import { IDeviceConnector } from '@/core/interfaces/device_connector';
import { DidCodec } from '@/core/interfaces/did_codec';
import { DiagnosticIdentifier } from '@/core/value_objects/diagnostic_identifier';
import { UDSResponse } from '@/core/value_objects/uds_response';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { errorMeta } from '@/lib/error_meta';
import { logInfo, logWarn } from '@/lib/logger';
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

export interface UDSHandlerOptions {
  /** Audit C1: TesterPresent (3E 00) period while the extended session stays open. */
  keepAliveMs?: number;
}

/** Runs a transport operation (in production, the `enqueueTransportOp` mutex). */
export type TransportRunner = <T>(op: () => Promise<T>) => Promise<T>;

/** UDS session state: not opened, extended (10 03 accepted) or default (10 03 rejected; 22 still allowed). */
export type UdsSessionState = 'none' | 'extended' | 'default';

/** An extended session nothing has read through for this long is left to lapse; the next DID read reopens it. */
export const KEEP_ALIVE_IDLE_MS = 30_000;

export const DEFAULT_UDS_OPTIONS: UDSHandlerOptions = {
  keepAliveMs: 2000
};

/**
 * UDS (ISO 14229) protocol handler. Manages diagnostic session lifecycle
 * and ReadDataByIdentifier over an injected IDeviceConnector (DIP).
 *
 * Timeout and retry belong to the connector (unlike the backend copy, RF6/RF7): a shorter timer here
 * gave up while the link was still waiting, so the next request overlapped the one in flight.
 *
 * SPEC 0024: DI decorators (@injectable/@inject/@unmanaged) removed for the
 * React Native/Hermes runtime — mobile constructs this class manually (no
 * Inversify container). The keep-alive differs from the backend copy: one queued TesterPresent at most.
 */
export class UDSHandler implements IProtocolHandler {
  private sessionOpen = false;
  private state: UdsSessionState = 'none';
  private keepAliveTimer: ReturnType<typeof setInterval> | undefined;
  private keepAliveRunner: TransportRunner | undefined;
  private openedAt = 0;

  constructor(
    private readonly connector: IDeviceConnector,
    private readonly codec: DidCodec,
    private readonly options: UDSHandlerOptions = DEFAULT_UDS_OPTIONS
  ) {}

  async openSession(sessionType: 'extended' | 'standard'): Promise<void> {
    const subfunction = UDS_SESSION_SUBFUNCTION[sessionType];
    const request = Buffer.from([UDS_SERVICE.DIAGNOSTIC_SESSION_CONTROL, subfunction]);
    const response = await this.exchange(request);
    this.assertPositive(response, UDS_POSITIVE_RESPONSE.DIAGNOSTIC_SESSION_CONTROL);
    this.sessionOpen = true;
    this.state = sessionType === 'extended' ? 'extended' : 'default';
    this.openedAt = Date.now();
    if (this.state === 'extended') this.startKeepAlive();
  }

  sessionState(): UdsSessionState {
    return this.state;
  }

  /**
   * Audit C1: enables periodic TesterPresent. Each tick goes through `runner`
   * (the transport mutex) so it does not clobber an in-flight request. Without a runner there is no keep-alive.
   */
  setKeepAliveRunner(runner: TransportRunner): void {
    this.keepAliveRunner = runner;
    if (this.state === 'extended') this.startKeepAlive();
  }

  /**
   * Audit C1: opens the UDS session on demand. If the ECU rejects 10 03 (NRC,
   * NO DATA, timeout) it continues in the default session, where 22 is usually
   * allowed: it never blocks the read. A link failure does propagate.
   */
  async ensureSession(): Promise<UdsSessionState> {
    if (this.state !== 'none') return this.state;
    try {
      await this.openSession('extended');
      logInfo('uds_handler', 'extended session opened on demand');
    } catch (error) {
      if (error instanceof ConnectionError) throw error;
      this.sessionOpen = true;
      this.state = 'default';
      logWarn('uds_handler', 'extended session rejected; continuing in default session', errorMeta(error));
    }
    return this.state;
  }

  /**
   * SPEC 0057: a fresh 10 03 attempt even if an earlier one was rejected (the
   * «Reintentar en sesión extendida» action). true = extended session open (keep-alive
   * running if a runner was set); false = rejected, the handler stays in the default session.
   * A link failure propagates.
   */
  async retryExtendedSession(): Promise<boolean> {
    if (this.state === 'extended') return true;
    try {
      await this.openSession('extended');
      logInfo('uds_handler', 'extended session opened on retry');
      return true;
    } catch (error) {
      if (error instanceof ConnectionError) throw error;
      this.sessionOpen = true;
      this.state = 'default';
      logWarn('uds_handler', 'extended session rejected on retry', errorMeta(error));
      return false;
    }
  }

  /** Stops the keep-alive without sending anything (disconnect or end of session). */
  dispose(): void {
    this.stopKeepAlive();
    this.sessionOpen = false;
    this.state = 'none';
  }

  async readDataByIdentifier(did: string): Promise<Buffer> {
    await this.ensureSession();
    if (!this.sessionOpen) throw new SessionNotOpenError();
    DiagnosticIdentifier.create(did); // validates format; throws InvalidDiagnosticIdentifierError
    const didBytes = this.codec.encode(did);
    const request = Buffer.concat([Buffer.from([UDS_SERVICE.READ_DATA_BY_IDENTIFIER]), didBytes]);
    const raw = await this.connector.send(request);
    const response = UDSResponse.parse(raw);
    this.assertPositive(response, UDS_POSITIVE_RESPONSE.READ_DATA_BY_IDENTIFIER);
    this.assertEcho(raw, didBytes);
    return raw.slice(3);
  }

  async closeSession(): Promise<void> {
    this.stopKeepAlive();
    if (!this.sessionOpen) return;
    if (this.state === 'default') {
      this.dispose();
      return;
    }
    const request = Buffer.from([
      UDS_SERVICE.DIAGNOSTIC_SESSION_CONTROL,
      UDS_SESSION_SUBFUNCTION.standard
    ]);
    try {
      const response = await this.exchange(request);
      this.assertPositive(response, UDS_POSITIVE_RESPONSE.DIAGNOSTIC_SESSION_CONTROL);
    } finally {
      this.sessionOpen = false;
      this.state = 'none';
    }
  }

  /** TesterPresent (3E 00): keeps the extended session alive. */
  async testerPresent(): Promise<void> {
    const response = await this.exchange(Buffer.from([UDS_SERVICE.TESTER_PRESENT, 0x00]));
    this.assertPositive(response, UDS_POSITIVE_RESPONSE.TESTER_PRESENT);
  }

  private startKeepAlive(): void {
    const period = this.options.keepAliveMs ?? 0;
    const runner = this.keepAliveRunner;
    if (this.keepAliveTimer || !runner || period <= 0) return;
    // One TesterPresent in the queue at most: on a busy bus the ticks must not pile up.
    let queued = false;
    this.keepAliveTimer = setInterval(() => {
      if (this.state !== 'extended') return this.stopKeepAlive();
      // Any DID read restarts the ECU's session timer, so TesterPresent only fills the pauses.
      const sinceRead = this.connector.msSinceRead?.();
      if (sinceRead !== undefined) {
        if (sinceRead !== null && sinceRead < period) return;
        if (Math.min(Date.now() - this.openedAt, sinceRead ?? Infinity) >= KEEP_ALIVE_IDLE_MS) return this.dispose();
      }
      if (queued) return;
      queued = true;
      // The session may have been closed while the tick waited for the bus.
      runner(async () => {
        if (this.state === 'extended') await this.testerPresent();
      })
        .catch((error: unknown) => {
          // The ECU will return to the default session: it will be reopened on the next DID read.
          logWarn('uds_handler', 'TesterPresent failed; session marked closed', errorMeta(error));
          this.dispose();
        })
        .finally(() => {
          queued = false;
        });
    }, period);
  }

  private stopKeepAlive(): void {
    if (this.keepAliveTimer) clearInterval(this.keepAliveTimer);
    this.keepAliveTimer = undefined;
  }

  // --- private helpers (each <=20 lines) ---
  private async exchange(request: Buffer): Promise<UDSResponse> {
    return UDSResponse.parse(await this.connector.send(request));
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
}
