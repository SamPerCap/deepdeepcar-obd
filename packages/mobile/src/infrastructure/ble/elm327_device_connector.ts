import { IDeviceConnector } from '@/core/interfaces/device_connector';
import { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import {
  ELM327_CR,
  encodeUdsToElm327,
  parseElm327Messages,
  findElm327ErrorToken,
  type EcuMessage,
  isStatusEcho
} from '@/infrastructure/ble/elm327_codec';
import { errorMeta } from '@/lib/error_meta';
import { responseIdFor } from '@/core/constants/ecu_names';
import { logInfo, logWarn } from '@/lib/logger';

export interface Elm327ConnectorOptions {
  header: string; // physical ATSH (UDS, engine ECU), hex without 'AT', e.g. '7E0'
  /** P1-1: functional header (broadcast) for OBD modes 01/02/03/07/09; all ECUs respond. */
  functionalHeader?: string;
  initSequence: readonly string[]; // AT cmds WITHOUT trailing CR; connector appends CR
  drainQuietMs: number; // quiet window for drain() (SPEC 0037)
  drainMaxMs: number; // cap total de drain() (SPEC 0037)
  maxRetries?: number; // SPEC 0045: retries after timeout/corrupt response (default 1)
  resetTimeoutMs?: number; // P1-3: dedicated ATZ timeout (clones are slow to reset)
  optionalInitCommands?: readonly string[]; // P1-3: if they fail (clone that does not support them, old trace) carry on
}

export const DEFAULT_ELM327_OPTIONS: Elm327ConnectorOptions = {
  header: '7E0',
  functionalHeader: '7DF',
  // P1-3: ATAT1 = adaptive timing (waits for a slow ECU without triggering NO DATA too early).
  // P1-1: ATH1 = CAN headers in the response, to know which ECU answered.
  initSequence: ['ATZ', 'ATE0', 'ATL0', 'ATS0', 'ATH1', 'ATAT1', 'ATSP0'],
  drainQuietMs: 60,
  drainMaxMs: 500,
  maxRetries: 1,
  resetTimeoutMs: 6000,
  optionalInitCommands: ['ATAT1', 'ATH1']
};

/** P1-1: OBD services (SAE J1979) requested via broadcast; the rest (UDS 10/22/3E/19) go to the physical ECU. */
const FUNCTIONAL_SERVICES = new Set([0x01, 0x02, 0x03, 0x06, 0x07, 0x09, 0x0a]);

/** SPEC 0045 RF5: only transient failures are retried; NO DATA, '?' or an NRC are final responses. */
function isRetryable(error: unknown): boolean {
  if (error instanceof TimeoutError) return true;
  // P1-2: BUS BUSY is transient (bus busy); the remaining error tokens are final.
  return error instanceof Elm327Error && /unparseable|empty response|incomplete multi-frame|BUS BUSY/.test(error.message);
}

/**
 * IDeviceConnector over a BleBytePipe for ELM327-class adapters (SPEC 0011).
 * Orchestrates lifecycle (open/init AT sequence/header/close), UDS<->ASCII-hex
 * via the pure codec, and connection state. Encoding boundary ('ascii') is
 * owned here. AT commands are data-driven from options (OCP): no AT literal is
 * hardcoded in send().
 *
 * SPEC 0024: DI decorators (@injectable/@inject/@unmanaged) removed for the
 * React Native/Hermes runtime — mobile constructs this class manually (no
 * Inversify container). Method bodies are byte-identical to the backend copy.
 */
export class Elm327DeviceConnector implements IDeviceConnector {
  private connected = false;
  /** ATSH header currently set on the adapter (avoids repeating ATSH on every request). */
  private currentHeader: string | null = null;
  /** false if the adapter or trace rejected the functional ATSH: everything goes to the physical header. */
  private functionalUsable = true;

  constructor(
    private readonly pipe: BleBytePipe,
    private readonly options: Elm327ConnectorOptions = DEFAULT_ELM327_OPTIONS
  ) {}

  isConnected(): boolean {
    return this.connected;
  }

  /**
   * Audit C2: reports a link drop (not a requested disconnect()). Marks the
   * connector as disconnected before notifying. No-op if the pipe does not support it.
   */
  onLinkLost(listener: (error: Error) => void): () => void {
    return (
      this.pipe.onDisconnected?.((error) => {
        this.connected = false;
        listener(error);
      }) ?? (() => undefined)
    );
  }

  async connect(address: string): Promise<void> {
    await this.pipe.open(address);
    await this.pipe.drain(this.options.drainQuietMs, this.options.drainMaxMs); // RF1: clears leftovers from a previous session
    this.currentHeader = null;
    this.functionalUsable = this.options.functionalHeader !== undefined;
    for (const cmd of this.options.initSequence) {
      try {
        await this.runAtCommand(cmd);
      } catch (error) {
        if (!(error instanceof Elm327Error) || !this.options.optionalInitCommands?.includes(cmd)) throw error;
        logWarn('elm327_connector', 'optional init command rejected; continuing', { cmd, ...errorMeta(error) });
      }
    }
    await this.runAtCommand('ATSH' + this.options.header);
    this.currentHeader = this.options.header;
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    await this.pipe.close();
    this.connected = false;
  }

  /**
   * SPEC 0057: `target` = physical request address of another ECU ('7E1'); applies to
   * UDS services only (OBD modes stay functional). With headers, the response of that
   * ECU (target + 8) is returned; if only other ECUs answered, it is NO DATA for the target.
   */
  async send(data: Buffer, target?: string): Promise<Buffer> {
    const messages = await this.sendAllEcu(data, target);
    if (target === undefined || FUNCTIONAL_SERVICES.has(data[0])) return messages[0].data;
    const expected = responseIdFor(target);
    if (expected === null || messages.every((m) => m.ecu === null)) return messages[0].data;
    const own = messages.find((m) => m.ecu === expected);
    if (!own) throw new Elm327Error(`ELM327: NO DATA (no response from ECU ${target})`);
    return own.data;
  }

  /**
   * SPEC 0046: all responses (one per ECU / multi-frame message). Same
   * retries as send(); used by modes 03/07 which can return several lines.
   */
  async sendAll(data: Buffer, target?: string): Promise<Buffer[]> {
    return (await this.sendAllEcu(data, target)).map((m) => m.data);
  }

  /**
   * P1-1: like sendAll but with the ECU that answered (CAN-ID, or null if the adapter gives no
   * headers). OBD modes go via broadcast (7DF); UDS to the physical ECU (7E0).
   */
  async sendAllEcu(data: Buffer, target?: string): Promise<EcuMessage[]> {
    if (!this.connected) {
      throw new ConnectionError('Elm327DeviceConnector.send() called before connect().');
    }
    const requestLine = Buffer.from(encodeUdsToElm327(data), 'ascii');
    await this.selectHeader(data[0], target ?? this.options.header);
    const retries = this.options.maxRetries ?? 1;
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (attempt > 0) {
        logWarn('elm327_connector', 'retrying request', { request: data.toString('hex'), attempt, ...errorMeta(lastError) });
        await this.pipe.drain(this.options.drainQuietMs, this.options.drainMaxMs); // discards the late response
      }
      try {
        return await this.sendOnce(data, requestLine);
      } catch (error) {
        lastError = error;
        if (!isRetryable(error)) throw error;
      }
    }
    throw lastError;
  }

  /** P1-1: changes the header only when needed; a rejected functional ATSH is disabled for the session. */
  private async selectHeader(service: number, physical: string): Promise<void> {
    const functional = this.options.functionalHeader;
    const target = functional !== undefined && this.functionalUsable && FUNCTIONAL_SERVICES.has(service) ? functional : physical;
    if (target === this.currentHeader) return;
    try {
      await this.runAtCommand('ATSH' + target);
      this.currentHeader = target;
    } catch (error) {
      if (!(error instanceof Elm327Error) || target !== functional) throw error;
      this.functionalUsable = false;
      logWarn('elm327_connector', 'functional header rejected; using physical header', { header: target, ...errorMeta(error) });
      if (this.currentHeader !== physical) {
        await this.runAtCommand('ATSH' + physical);
        this.currentHeader = physical;
      }
    }
  }

  private async sendOnce(data: Buffer, requestLine: Buffer): Promise<EcuMessage[]> {
    let raw = await this.pipe.writeAndRead(requestLine);
    if (isStatusEcho(raw.toString('ascii'))) {
      await this.pipe.drain(this.options.drainQuietMs, this.options.drainMaxMs);
      logInfo('elm327_connector', 'status echo OK; drain and resend once', { request: data.toString('hex') });
      raw = await this.pipe.writeAndRead(requestLine); // re-emite UNA vez
      if (isStatusEcho(raw.toString('ascii'))) {
        // SPEC 0045: the 0037 resync is already spent; not transient, not retried.
        logWarn('elm327_connector', 'persistent status echo after resync', { request: data.toString('hex') });
        throw new Elm327Error('ELM327: persistent status echo (OK) after resync.');
      }
    }
    try {
      return parseElm327Messages(raw.toString('ascii')); // still non-hex -> throws (CA3); P1-1: CAN-ID if there are headers
    } catch (error) {
      // SPEC 0054 RF3: NO DATA is a legitimate ECU response (unsupported PID), not a failure.
      const level = /NO DATA/.test(raw.toString('ascii').toUpperCase()) ? logInfo : logWarn;
      level('elm327_connector', 'response rejected by codec', {
        request: data.toString('hex'),
        rawHex: raw.toString('hex'),
        rawText: raw.toString('ascii'),
        ...errorMeta(error)
      });
      throw error;
    }
  }

  private async runAtCommand(cmd: string): Promise<void> {
    const line = cmd + ELM327_CR;
    const timeoutMs = cmd === 'ATZ' ? this.options.resetTimeoutMs : undefined;
    const raw = await this.pipe.writeAndRead(Buffer.from(line, 'ascii'), timeoutMs);
    const text = raw.toString('ascii').toUpperCase();
    const token = findElm327ErrorToken(text);
    if (token !== null) {
      logWarn('elm327_connector', 'AT command failed', { cmd, token, rawText: text });
      throw new Elm327Error(`ELM327: init command "${cmd}" failed (${token}).`);
    }
  }
}
