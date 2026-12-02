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
import { logInfo, logWarn } from '@/lib/logger';

export interface Elm327ConnectorOptions {
  header: string; // ATSH físico (UDS, ECU de motor), hex sin 'AT', p. ej. '7E0'
  /** P1-1: cabecera funcional (broadcast) para los modos OBD 01/02/03/07/09; responden todas las ECU. */
  functionalHeader?: string;
  initSequence: readonly string[]; // AT cmds WITHOUT trailing CR; connector appends CR
  drainQuietMs: number; // ventana de silencio para drain() (SPEC 0037)
  drainMaxMs: number; // cap total de drain() (SPEC 0037)
  maxRetries?: number; // SPEC 0045: reintentos tras timeout/respuesta corrupta (defecto 1)
  resetTimeoutMs?: number; // P1-3: timeout propio de ATZ (los clones tardan en reiniciar)
  optionalInitCommands?: readonly string[]; // P1-3: si fallan (clon que no los soporta, traza antigua) se sigue
}

export const DEFAULT_ELM327_OPTIONS: Elm327ConnectorOptions = {
  header: '7E0',
  functionalHeader: '7DF',
  // P1-3: ATAT1 = timing adaptativo (espera a la ECU lenta sin disparar NO DATA antes de tiempo).
  // P1-1: ATH1 = cabeceras CAN en la respuesta, para saber qué ECU contestó.
  initSequence: ['ATZ', 'ATE0', 'ATL0', 'ATS0', 'ATH1', 'ATAT1', 'ATSP0'],
  drainQuietMs: 60,
  drainMaxMs: 500,
  maxRetries: 1,
  resetTimeoutMs: 6000,
  optionalInitCommands: ['ATAT1', 'ATH1']
};

/** P1-1: servicios OBD (SAE J1979) que se piden en broadcast; el resto (UDS 10/22/3E/19) va a la ECU física. */
const FUNCTIONAL_SERVICES = new Set([0x01, 0x02, 0x03, 0x06, 0x07, 0x09, 0x0a]);

/** SPEC 0045 RF5: solo se reintenta lo transitorio; NO DATA, '?' o un NRC son respuestas definitivas. */
function isRetryable(error: unknown): boolean {
  if (error instanceof TimeoutError) return true;
  // P1-2: BUS BUSY es transitorio (bus ocupado); el resto de tokens de error son definitivos.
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
  /** Cabecera ATSH vigente en el adaptador (evita repetir ATSH en cada petición). */
  private currentHeader: string | null = null;
  /** false si el adaptador o la traza rechazó el ATSH funcional: todo va a la cabecera física. */
  private functionalUsable = true;

  constructor(
    private readonly pipe: BleBytePipe,
    private readonly options: Elm327ConnectorOptions = DEFAULT_ELM327_OPTIONS
  ) {}

  isConnected(): boolean {
    return this.connected;
  }

  /**
   * Auditoría C2: avisa del corte del enlace (no del disconnect() pedido). Marca el
   * connector como desconectado antes de avisar. No-op si el pipe no lo soporta.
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
    await this.pipe.drain(this.options.drainQuietMs, this.options.drainMaxMs); // RF1: limpia sobrante de sesión previa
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

  async send(data: Buffer): Promise<Buffer> {
    return (await this.sendAll(data))[0];
  }

  /**
   * SPEC 0046: todas las respuestas (una por ECU / mensaje multi-frame). Mismos
   * reintentos que send(); usado por modos 03/07 que pueden traer varias líneas.
   */
  async sendAll(data: Buffer): Promise<Buffer[]> {
    return (await this.sendAllEcu(data)).map((m) => m.data);
  }

  /**
   * P1-1: como sendAll pero con la ECU que respondió (CAN-ID, o null si el adaptador no da
   * cabeceras). Los modos OBD van en broadcast (7DF); UDS a la ECU física (7E0).
   */
  async sendAllEcu(data: Buffer): Promise<EcuMessage[]> {
    if (!this.connected) {
      throw new ConnectionError('Elm327DeviceConnector.send() called before connect().');
    }
    const requestLine = Buffer.from(encodeUdsToElm327(data), 'ascii');
    await this.selectHeader(data[0]);
    const retries = this.options.maxRetries ?? 1;
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      if (attempt > 0) {
        logWarn('elm327_connector', 'retrying request', { request: data.toString('hex'), attempt, ...errorMeta(lastError) });
        await this.pipe.drain(this.options.drainQuietMs, this.options.drainMaxMs); // descarta la respuesta tardía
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

  /** P1-1: cambia la cabecera solo si hace falta; un ATSH funcional rechazado se desactiva para la sesión. */
  private async selectHeader(service: number): Promise<void> {
    const functional = this.options.functionalHeader;
    const target = functional !== undefined && this.functionalUsable && FUNCTIONAL_SERVICES.has(service) ? functional : this.options.header;
    if (target === this.currentHeader) return;
    try {
      await this.runAtCommand('ATSH' + target);
      this.currentHeader = target;
    } catch (error) {
      if (!(error instanceof Elm327Error) || target !== functional) throw error;
      this.functionalUsable = false;
      logWarn('elm327_connector', 'functional header rejected; using physical header', { header: target, ...errorMeta(error) });
      if (this.currentHeader !== this.options.header) {
        await this.runAtCommand('ATSH' + this.options.header);
        this.currentHeader = this.options.header;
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
        // SPEC 0045: el resync de 0037 ya se gastó; no es transitorio, no se reintenta.
        logWarn('elm327_connector', 'persistent status echo after resync', { request: data.toString('hex') });
        throw new Elm327Error('ELM327: persistent status echo (OK) after resync.');
      }
    }
    try {
      return parseElm327Messages(raw.toString('ascii')); // sigue no-hex -> lanza (CA3); P1-1: CAN-ID si hay cabeceras
    } catch (error) {
      // SPEC 0054 RF3: NO DATA es una respuesta legítima de la ECU (PID no soportado), no un fallo.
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
