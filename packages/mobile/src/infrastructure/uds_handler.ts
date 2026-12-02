import { IProtocolHandler } from '@/core/interfaces/protocol_handler';
import { IDeviceConnector } from '@/core/interfaces/device_connector';
import { DidCodec } from '@/core/interfaces/did_codec';
import { DiagnosticIdentifier } from '@/core/value_objects/diagnostic_identifier';
import { UDSResponse } from '@/core/value_objects/uds_response';
import { TimeoutError } from '@/core/exceptions/timeout_error';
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
  timeoutMs: number;
  maxAttempts: number; // total attempts (1 original + retries); 2 => 1 retry
  retryDelayMs: number;
  /** Auditoría C1: periodo de TesterPresent (3E 00) mientras la sesión extendida siga abierta. */
  keepAliveMs?: number;
}

/** Ejecuta una operación de transporte (en producción, el mutex `enqueueTransportOp`). */
export type TransportRunner = <T>(op: () => Promise<T>) => Promise<T>;

/** Estado de sesión UDS: sin abrir, extendida (10 03 aceptada) o por defecto (10 03 rechazada; 22 sigue permitido). */
export type UdsSessionState = 'none' | 'extended' | 'default';

export const DEFAULT_UDS_OPTIONS: UDSHandlerOptions = {
  timeoutMs: 1000,
  maxAttempts: 2,
  retryDelayMs: 100,
  keepAliveMs: 2000
};

/**
 * UDS (ISO 14229) protocol handler. Manages diagnostic session lifecycle
 * and ReadDataByIdentifier over an injected IDeviceConnector (DIP). Adds
 * per-command timeout (RF6) and retry-on-timeout (RF7).
 *
 * SPEC 0024: DI decorators (@injectable/@inject/@unmanaged) removed for the
 * React Native/Hermes runtime — mobile constructs this class manually (no
 * Inversify container). Method bodies are byte-identical to the backend copy.
 */
export class UDSHandler implements IProtocolHandler {
  private sessionOpen = false;
  private state: UdsSessionState = 'none';
  private keepAliveTimer: ReturnType<typeof setInterval> | undefined;
  private keepAliveRunner: TransportRunner | undefined;

  constructor(
    private readonly connector: IDeviceConnector,
    private readonly codec: DidCodec,
    private readonly options: UDSHandlerOptions = DEFAULT_UDS_OPTIONS
  ) {}

  async openSession(sessionType: 'extended' | 'standard'): Promise<void> {
    const subfunction = UDS_SESSION_SUBFUNCTION[sessionType];
    const request = Buffer.from([UDS_SERVICE.DIAGNOSTIC_SESSION_CONTROL, subfunction]);
    const response = await this.exchange(request, 'openSession');
    this.assertPositive(response, UDS_POSITIVE_RESPONSE.DIAGNOSTIC_SESSION_CONTROL);
    this.sessionOpen = true;
    this.state = sessionType === 'extended' ? 'extended' : 'default';
    if (this.state === 'extended') this.startKeepAlive();
  }

  sessionState(): UdsSessionState {
    return this.state;
  }

  /**
   * Auditoría C1: activa el TesterPresent periódico. Cada tick pasa por `runner`
   * (el mutex de transporte) para no pisar una petición en vuelo. Sin runner no hay keep-alive.
   */
  setKeepAliveRunner(runner: TransportRunner): void {
    this.keepAliveRunner = runner;
    if (this.state === 'extended') this.startKeepAlive();
  }

  /**
   * Auditoría C1: abre la sesión UDS bajo demanda. Si la ECU rechaza 10 03 (NRC,
   * NO DATA, timeout) se sigue en la sesión por defecto, donde 22 suele estar
   * permitido: nunca bloquea la lectura. Un fallo de enlace sí se propaga.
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

  /** Para el keep-alive sin enviar nada (desconexión o fin de sesión). */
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
    const raw = await this.withRetry(() => this.sendWithTimeout(request, 'readDataByIdentifier'));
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
      const response = await this.exchange(request, 'closeSession');
      this.assertPositive(response, UDS_POSITIVE_RESPONSE.DIAGNOSTIC_SESSION_CONTROL);
    } finally {
      this.sessionOpen = false;
      this.state = 'none';
    }
  }

  /** TesterPresent (3E 00): mantiene viva la sesión extendida. */
  async testerPresent(): Promise<void> {
    const response = await this.exchange(Buffer.from([UDS_SERVICE.TESTER_PRESENT, 0x00]), 'testerPresent');
    this.assertPositive(response, UDS_POSITIVE_RESPONSE.TESTER_PRESENT);
  }

  private startKeepAlive(): void {
    const period = this.options.keepAliveMs ?? 0;
    const runner = this.keepAliveRunner;
    if (this.keepAliveTimer || !runner || period <= 0) return;
    this.keepAliveTimer = setInterval(() => {
      if (this.state !== 'extended') return this.stopKeepAlive();
      runner(() => this.testerPresent()).catch((error: unknown) => {
        // La ECU volverá a sesión por defecto: se reabrirá en la siguiente lectura de DID.
        logWarn('uds_handler', 'TesterPresent failed; session marked closed', errorMeta(error));
        this.dispose();
      });
    }, period);
  }

  private stopKeepAlive(): void {
    if (this.keepAliveTimer) clearInterval(this.keepAliveTimer);
    this.keepAliveTimer = undefined;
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
