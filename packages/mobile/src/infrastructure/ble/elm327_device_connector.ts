import { IDeviceConnector } from '@/core/interfaces/device_connector';
import { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import { UDS_SERVICE } from '@/infrastructure/uds_constants';
import { AdapterUnsupportedError } from '@/core/exceptions/adapter_unsupported_error';
import { assertReadOnlyRequest } from '@/core/constants/read_only_services';
import {
  ELM327_CR,
  encodeUdsToElm327,
  parseElm327Messages,
  findElm327ErrorToken,
  type EcuMessage,
  isStatusEcho
} from '@/infrastructure/ble/elm327_codec';
import { errorMeta } from '@/lib/error_meta';
import { isGatewayUnit, responseIdFor } from '@/core/constants/ecu_names';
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

/**
 * SPEC 0070 RF2: per-request link options of the read path (sensor_reader only).
 * `physical`: an OBD mode goes to the physical header (one responder, no ATSH switch next to UDS reads).
 * `responses`: ELM327 response-count hint (1-15, the CAN frames expected), so the adapter returns on
 * the last expected frame instead of waiting for its timeout.
 */
export interface SendOptions {
  readonly physical?: boolean;
  readonly responses?: number;
}

/** UDS «response pending» (NRC 0x78): the final answer follows later. */
const isPendingOnly = (messages: readonly EcuMessage[]): boolean =>
  messages.length > 0 && messages.every((m) => m.data.length >= 3 && m.data[0] === 0x7f && m.data[2] === 0x78);

/** SPEC 0061 RF2: what the adapter accepted at connect time (AT CRA / AT FC). */
export interface AdapterCapabilities {
  /** `AT CRA <id>` answered OK: responses of gateway-routed units can be let through. */
  readonly canFilter: boolean;
  /** `AT FC SM 0` answered OK (and no later FC setup was rejected): multi-frame answers from units. */
  readonly canFlowControl: boolean;
}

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
  /** SPEC 0061: probed once per connection, before the first gateway-unit request; false until then. */
  private capabilitiesProbed = false;
  private canFilter = false;
  private canFlowControl = false;
  /** SPEC 0061: gateway unit the receive filter / flow control currently point at (null = adapter defaults). */
  private unitTarget: string | null = null;
  /** true while AT FC SM 1 is active on the adapter. */
  private flowControlOn = false;
  /** true when a reply was lost or came late: header, filter and flow control of the adapter are no longer known. */
  private adapterStateUnknown = false;
  /** When each ECU (request address) last answered a 0x22: that traffic keeps its UDS session open. */
  private readonly lastReadAt = new Map<string, number>();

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
    this.lastReadAt.clear();
    this.functionalUsable = this.options.functionalHeader !== undefined;
    for (const cmd of this.options.initSequence) {
      try {
        await this.runAtCommand(cmd);
      } catch (error) {
        if (!(error instanceof Elm327Error) || !this.options.optionalInitCommands?.includes(cmd)) throw error;
        logWarn('elm327_connector', 'optional init command rejected; continuing', { cmd, ...errorMeta(error) });
      }
    }
    this.capabilitiesProbed = false;
    this.unitTarget = null;
    this.flowControlOn = false;
    await this.runAtCommand('ATSH' + this.options.header);
    this.currentHeader = this.options.header;
    this.adapterStateUnknown = false;
    this.connected = true;
  }

  /** SPEC 0061 RF2: what the adapter accepted; null until the first gateway-unit request of this connection. */
  capabilities(): AdapterCapabilities | null {
    return this.capabilitiesProbed ? { canFilter: this.canFilter, canFlowControl: this.canFlowControl } : null;
  }

  /**
   * SPEC 0061 RF2: once per connection, right before the first request to a gateway unit (lazy, so
   * a connection that only talks to 7Ex is byte-identical to before). `AT CRA 7E8` then `AT CRA`
   * (back to automatic filtering, so broadcast still hears every ECU) and `AT FC SM 0`. Any adapter
   * answer other than OK only lowers the capability; only a link failure propagates. If the adapter
   * takes `AT CRA 7E8` but not the bare reset, `AT AR` puts automatic filtering back (otherwise the
   * filter would stay on 7E8 and broadcast would stop hearing the gearbox).
   */
  private async probeCapabilities(): Promise<void> {
    this.capabilitiesProbed = true;
    const filterOk = await this.tryAtCommands(['ATCRA7E8']);
    const resetOk = filterOk && (await this.tryAtCommands(['ATCRA']));
    if (filterOk && !resetOk) await this.tryAtCommands(['ATAR']); // best effort: back to automatic filtering
    this.canFilter = resetOk;
    this.canFlowControl = await this.tryAtCommands(['ATFCSM0']);
    logInfo('elm327_connector', 'adapter capabilities', { canFilter: this.canFilter, canFlowControl: this.canFlowControl });
  }

  /** Runs the AT commands in order; false at the first adapter-side failure. */
  private async tryAtCommands(cmds: readonly string[]): Promise<boolean> {
    try {
      for (const cmd of cmds) await this.runAtCommand(cmd);
      return true;
    } catch (error) {
      if (error instanceof ConnectionError) throw error;
      logWarn('elm327_connector', 'adapter capability not available', { cmds: cmds.join(' '), ...errorMeta(error) });
      return false;
    }
  }

  async disconnect(): Promise<void> {
    await this.pipe.close();
    this.connected = false;
  }

  /**
   * SPEC 0057: `target` = physical request address of another ECU ('7E1'); applies to
   * UDS services only (OBD modes stay functional). With headers, the response of that
   * ECU (`responseIdFor(target)`: +8 for 7Ex, the table for gateway units, SPEC 0061) is
   * returned; if only other ECUs answered, it is NO DATA for the target.
   */
  async send(data: Buffer, target?: string, options: SendOptions = {}): Promise<Buffer> {
    const messages = await this.sendAllEcu(data, target, options);
    if (options.physical && FUNCTIONAL_SERVICES.has(data[0])) return this.ownMessage(messages, target ?? this.options.header);
    if (target === undefined || FUNCTIONAL_SERVICES.has(data[0])) return messages[0].data;
    return this.ownMessage(messages, target);
  }

  /** The answer of `target` (its response CAN-ID); without headers, the first one. */
  private ownMessage(messages: readonly EcuMessage[], target: string): Buffer {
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
  async sendAllEcu(data: Buffer, target?: string, options: SendOptions = {}): Promise<EcuMessage[]> {
    if (!this.connected) {
      throw new ConnectionError('Elm327DeviceConnector.send() called before connect().');
    }
    // SPEC 0063 RF3: read-only whitelist, checked before any byte (header included) reaches the adapter.
    assertReadOnlyRequest(data);
    const hint = options.responses;
    if (hint !== undefined && !(Number.isInteger(hint) && hint >= 1 && hint <= 15)) {
      throw new RangeError(`ELM327 response-count hint must be 1-15, got ${hint}.`);
    }
    const plainLine = Buffer.from(encodeUdsToElm327(data), 'ascii');
    const requestLine = hint === undefined ? plainLine : Buffer.from(encodeUdsToElm327(data).replace(ELM327_CR, hint.toString(16).toUpperCase() + ELM327_CR), 'ascii');
    const physical = target ?? this.options.header;
    const unit = !FUNCTIONAL_SERVICES.has(data[0]) && isGatewayUnit(physical) ? physical.toUpperCase() : null;
    if (this.adapterStateUnknown) await this.resyncAdapter();
    if (unit !== null && !this.capabilitiesProbed) await this.probeCapabilities();
    if (unit !== null && !this.canFilter) {
      throw new AdapterUnsupportedError(`ELM327: the adapter cannot filter responses from unit ${unit} (AT CRA rejected).`);
    }
    // Leaving a unit: drop its receive filter BEFORE the header changes, so a failed restore never
    // leaves a 7Ex/7DF header behind a filter that only lets the unit through. Entering: header first.
    if (unit === null) await this.selectReceive(null);
    await this.selectHeader(data[0], unit ?? physical, options.physical === true);
    if (unit !== null) await this.selectReceive(unit);
    const retries = this.options.maxRetries ?? 1;
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (attempt > 0) {
        logWarn('elm327_connector', 'retrying request', { request: data.toString('hex'), attempt, ...errorMeta(lastError) });
        await this.pipe.drain(this.options.drainQuietMs, this.options.drainMaxMs); // discards the late response
      }
      try {
        // A retry drops the hint: an answer longer than the hinted one would be cut short again.
        const messages = await this.sendOnce(data, attempt === 0 ? requestLine : plainLine);
        if (data[0] === UDS_SERVICE.READ_DATA_BY_IDENTIFIER) this.lastReadAt.set((unit ?? physical).toUpperCase(), Date.now());
        if (hint === undefined || !isPendingOnly(messages)) return messages;
        // SPEC 0070 RF2: the hint made the adapter stop at «response pending»; the final answer is still
        // coming. Discard it and ask again without the hint, so it never lands in the next request.
        logInfo('elm327_connector', 'response pending under a count hint; resend without it', { request: data.toString('hex') });
        await this.pipe.drain(this.options.drainQuietMs, this.options.drainMaxMs);
        return await this.sendOnce(data, plainLine);
      } catch (error) {
        lastError = error;
        // SPEC 0061 RF3: without flow control a unit's multi-frame answer stops after the first frame.
        if (unit !== null && !this.flowControlOn && error instanceof Elm327Error && /incomplete multi-frame/.test(error.message)) {
          throw new AdapterUnsupportedError(`ELM327: multi-frame answer from unit ${unit} needs flow control the adapter does not support.`, error, 'no_flow_control');
        }
        if (!isRetryable(error)) throw error;
      }
    }
    throw lastError;
  }

  /**
   * The caller suspects the adapter is not addressing what this connector believes (the engine gives
   * NO DATA to codes it answers): the next request sets filter, flow control and header again.
   */
  invalidateAdapterState(): void {
    this.adapterStateUnknown = true;
  }

  /**
   * After a timeout the adapter may have obeyed a command whose OK was lost, or dropped one because it
   * was still busy. Trusting the remembered header/filter then sends engine requests to a unit, or
   * filters out the engine's answers: NO DATA to everything until another unit is read (trip of
   * 2026-12-30: 28 s). Back to the defaults, whatever the adapter had.
   */
  private async resyncAdapter(): Promise<void> {
    logInfo('elm327_connector', 'adapter state unknown; setting filter and header again', { header: this.currentHeader, unit: this.unitTarget });
    await this.pipe.drain(this.options.drainQuietMs, this.options.drainMaxMs); // the late reply, if it is already here
    if (this.canFilter) await this.runAtCommand('ATCRA');
    if (this.canFlowControl || this.flowControlOn) await this.runAtCommand('ATFCSM0');
    this.unitTarget = null;
    this.flowControlOn = false;
    await this.runAtCommand('ATSH' + this.options.header);
    this.currentHeader = this.options.header;
    this.adapterStateUnknown = false;
  }

  /** Every exchange with the adapter; a timeout leaves its state unknown. */
  private async exchange(line: Buffer, timeoutMs?: number): Promise<Buffer> {
    try {
      return await this.pipe.writeAndRead(line, timeoutMs);
    } catch (error) {
      if (error instanceof TimeoutError) this.adapterStateUnknown = true;
      throw error;
    }
  }

  /** Time since `target` (default: the engine) last answered a 0x22 on this connection; null = never. */
  msSinceRead(target: string = this.options.header): number | null {
    const at = this.lastReadAt.get(target.toUpperCase());
    return at === undefined ? null : Date.now() - at;
  }

  /** P1-1: changes the header only when needed; a rejected functional ATSH is disabled for the session. */
  private async selectHeader(service: number, physical: string, forcePhysical: boolean = false): Promise<void> {
    const functional = this.options.functionalHeader;
    const target =
      !forcePhysical && functional !== undefined && this.functionalUsable && FUNCTIONAL_SERVICES.has(service) ? functional : physical;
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

  /**
   * SPEC 0061 RF3: receive filter and ISO-TP flow control for a gateway-routed unit (`unit`),
   * or back to the adapter defaults (null: 7Ex or functional). Only sent when the active unit
   * changes. An FC setup the adapter rejects degrades the session to single-frame reads.
   */
  private async selectReceive(unit: string | null): Promise<void> {
    if (unit === this.unitTarget) return;
    if (unit === null) {
      await this.runAtCommand('ATCRA');
      if (this.flowControlOn) await this.runAtCommand('ATFCSM0');
      this.flowControlOn = false;
      this.unitTarget = null;
      return;
    }
    await this.runAtCommand('ATCRA' + (responseIdFor(unit) as string));
    this.unitTarget = unit;
    if (!this.canFlowControl) return;
    try {
      await this.runAtCommand('ATFCSH' + unit);
      await this.runAtCommand('ATFCSD300000');
      await this.runAtCommand('ATFCSM1');
      this.flowControlOn = true;
    } catch (error) {
      if (!(error instanceof Elm327Error)) throw error;
      this.canFlowControl = false;
      this.flowControlOn = false;
      logWarn('elm327_connector', 'flow control setup rejected; single-frame reads only', { unit, ...errorMeta(error) });
      await this.runAtCommand('ATFCSM0').catch((e: unknown) => {
        if (e instanceof ConnectionError) throw e; // only a link loss matters here
      });
    }
  }

  private async sendOnce(data: Buffer, requestLine: Buffer): Promise<EcuMessage[]> {
    let raw = await this.exchange(requestLine);
    if (isStatusEcho(raw.toString('ascii'))) {
      await this.pipe.drain(this.options.drainQuietMs, this.options.drainMaxMs);
      logInfo('elm327_connector', 'status echo OK; drain and resend once', { request: data.toString('hex') });
      raw = await this.exchange(requestLine); // re-emite UNA vez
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

  /**
   * SPEC 0087 RF6: supply voltage at the adapter's OBD pin (`AT RV`, «12.4V»). The adapter measures it
   * itself: nothing goes on the bus, so it can answer while the ECU is down (cranking). Never retried:
   * a late value would be placed at the wrong moment. Call it inside the transport mutex like any request.
   * @throws Elm327Error on an error token, signs of a restarted adapter or anything that is not a voltage.
   */
  async readSupplyVoltage(): Promise<number> {
    if (!this.connected) throw new ConnectionError('Elm327DeviceConnector.readSupplyVoltage() called before connect().');
    const text = (await this.exchange(Buffer.from('ATRV' + ELM327_CR, 'ascii'))).toString('ascii').toUpperCase();
    // Echo was switched off at connect: the banner, or the command coming back, means the setup is lost.
    if (/ELM327|ATRV/.test(text)) throw new Elm327Error('ELM327: adapter reset (it lost its setup).');
    const token = findElm327ErrorToken(text);
    if (token !== null) throw new Elm327Error(`ELM327: AT RV failed (${token}).`);
    const match = /(?:^|[^\d.])(\d{1,2}\.\d{1,2})\s*V/.exec(text);
    if (!match) throw new Elm327Error('ELM327: AT RV answered something that is not a voltage.');
    return Number(match[1]);
  }

  private async runAtCommand(cmd: string): Promise<void> {
    const line = cmd + ELM327_CR;
    const timeoutMs = cmd === 'ATZ' ? this.options.resetTimeoutMs : undefined;
    const run = async (): Promise<string> => (await this.exchange(Buffer.from(line, 'ascii'), timeoutMs)).toString('ascii').toUpperCase();
    let text = await run();
    let token = findElm327ErrorToken(text);
    // Once connected every AT command answers OK or '?'. Anything else is the late reply of an earlier
    // request, and the adapter may have dropped this command while it was busy: repeat it once.
    const outOfStep = (): boolean => this.connected && token !== '?' && !/OK/.test(text);
    if (outOfStep()) {
      logWarn('elm327_connector', 'AT command not acknowledged; repeating it', { cmd, rawText: text });
      await this.pipe.drain(this.options.drainQuietMs, this.options.drainMaxMs);
      text = await run();
      token = findElm327ErrorToken(text);
      if (outOfStep()) {
        this.adapterStateUnknown = true;
        // Without the token: a NO DATA here would be read as the ECU going silent.
        throw new Elm327Error(`ELM327: command "${cmd}" not acknowledged.`);
      }
    }
    if (token !== null) {
      logWarn('elm327_connector', 'AT command failed', { cmd, token, rawText: text });
      throw new Elm327Error(`ELM327: init command "${cmd}" failed (${token}).`);
    }
  }
}
