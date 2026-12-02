import { Elm327Error } from '@/infrastructure/ble/elm327_errors';

/**
 * Pure UDS-bytes <-> ELM327 ASCII-hex translation plus adapter error-token
 * detection (SPEC 0011). No class, state, or DI: stateless functions only.
 * Encoding boundary ('ascii') is owned by the connector; this module works
 * in string/Buffer terms exclusively.
 */

export const ELM327_PROMPT = '>'; // char
export const ELM327_PROMPT_BYTE = 0x3e; // byte
export const ELM327_CR = '\r'; // 0x0d

/**
 * Error tokens an ELM327 adapter emits (uppercased substring -> message).
 * Precedence is array order (top-down): the first match wins.
 */
const ERROR_TOKENS: ReadonlyArray<readonly [string, RegExp, string]> = [
  ['NO DATA', /NO DATA/, 'ELM327: NO DATA (no response from ECU)'],
  ['UNABLE TO CONNECT', /UNABLE TO CONNECT/, 'ELM327: UNABLE TO CONNECT'],
  ['CAN ERROR', /CAN ERROR/, 'ELM327: CAN ERROR'],
  ['BUS ERROR', /BUS ERROR/, 'ELM327: BUS ERROR'],
  ['BUS BUSY', /BUS BUSY/, 'ELM327: BUS BUSY'],
  ['DATA ERROR', /<?DATA ERROR/, 'ELM327: DATA ERROR'],
  ['RX ERROR', /<RX ERROR/, 'ELM327: RX ERROR'],
  ['FB ERROR', /FB ERROR/, 'ELM327: FB ERROR'],
  ['LV RESET', /LV RESET/, 'ELM327: LV RESET (low voltage reset)'],
  ['BUFFER FULL', /BUFFER FULL/, 'ELM327: BUFFER FULL'],
  ['STOPPED', /STOPPED/, 'ELM327: STOPPED'],
  ['ERR', /(^|[^A-Z])ERR\d{2}/, 'ELM327: internal error (ERRxx)'],
  // P1-2: '?' solo cuenta como línea completa (antes `includes`: cualquier '?' suelto era error).
  ['?', /(^|[\r\n>])\s*\?\s*($|[\r\n>])/, 'ELM327: unrecognized command (?)']
];

/**
 * Buffer[0x22,0x00,0x93] -> "220093\r"; Buffer[0x10,0x03] -> "1003\r".
 * Uppercase, zero-padded 2 hex chars/byte, no separators, append CR.
 * Throws Elm327Error if raw is empty. No 'AT' prefix (connector's job).
 */
export function encodeUdsToElm327(raw: Buffer): string {
  if (raw.length === 0) {
    throw new Elm327Error('ELM327: cannot encode an empty UDS request.');
  }
  return raw.toString('hex').toUpperCase() + ELM327_CR;
}

/**
 * "62 00 93 18
>" -> Buffer[0x62,0x00,0x93,0x18]; "5003

>" -> [0x50,0x03];
 * "7F 22 31
>" -> [0x7f,0x22,0x31] (negative-response PASSTHROUGH, no throw).
 * Detects ELM327 error tokens (throws Elm327Error). Throws on
 * odd-length/non-hex/empty.
 *
 * SPEC 0045: multi-frame ISO-TP ("014
0:4902...
1:...") se reensambla; si
 * responden varias ECU devuelve la PRIMERA respuesta (ver splitElm327Responses).
 */
export function decodeElm327ToUds(text: string): Buffer {
  return splitElm327Responses(text)[0];
}

/** Bytes de control que meten algunos clones BLE (todo salvo CR/LF) y no-ASCII. */
// eslint-disable-next-line no-control-regex -- el objetivo es justo eliminar bytes de control
const CONTROL_BYTES = /[\x00-\x09\x0b\x0c\x0e-\x1f\x7f-￿]/g;
const ISO_TP_LENGTH = /^[0-9A-F]{3}$/;
const ISO_TP_FRAME = /^[0-9A-F]:/;

/**
 * SPEC 0045 RF1-RF4 — una respuesta por mensaje: cada línea simple es un
 * mensaje; una cabecera de longitud de 3 hex seguida de líneas `N:` es un
 * mensaje multi-frame (datos concatenados en orden y recortados a la longitud).
 * Cualquier entrada produce Buffer[] no vacío o Elm327Error.
 */
export function splitElm327Responses(text: string): Buffer[] {
  const upper = text.toUpperCase().replace(CONTROL_BYTES, '');
  for (const [, pattern, message] of ERROR_TOKENS) {
    if (pattern.test(upper)) throw new Elm327Error(message);
  }
  const lines = responseLines(upper);
  if (lines.length === 0) {
    throw new Elm327Error('ELM327: empty response (no hex payload).');
  }
  const out: Buffer[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (ISO_TP_LENGTH.test(line) && i + 1 < lines.length && ISO_TP_FRAME.test(lines[i + 1])) {
      const length = parseInt(line, 16);
      let hex = '';
      while (i + 1 < lines.length && ISO_TP_FRAME.test(lines[i + 1])) {
        hex += lines[++i].slice(2);
      }
      assertHex(hex, text);
      if (hex.length < length * 2) {
        throw new Elm327Error(`ELM327: incomplete multi-frame response (${hex.length / 2}/${length} bytes).`);
      }
      out.push(Buffer.from(hex.slice(0, length * 2), 'hex'));
    } else {
      assertHex(line, text);
      out.push(Buffer.from(line, 'hex'));
    }
  }
  return out;
}

function assertHex(hex: string, original: string): void {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9A-F]+$/.test(hex)) {
    throw new Elm327Error(`ELM327: unparseable hex response "${original}".`);
  }
}

/**
 * True si `text` es un eco de estado AT desnudo ("OK") sin payload hex — una
 * línea de estado sobrante, no datos (SPEC 0037). Reutiliza el stripping de
 * prompt/ruido/espacios; NO trata tokens de error (esos ya los ve el codec).
 */
export function isStatusEcho(text: string): boolean {
  const promptIndex = text.toUpperCase().indexOf(ELM327_PROMPT);
  const body = (promptIndex >= 0 ? text.slice(0, promptIndex) : text)
    .toUpperCase()
    .replace(/[\r\n \t]/g, '');
  return body === 'OK';
}

/** Returns matched error token, or null. */
export function findElm327ErrorToken(upperText: string): string | null {
  for (const [token, pattern] of ERROR_TOKENS) {
    if (pattern.test(upperText)) return token;
  }
  return null;
}

/**
 * Mensajes informativos del ELM327 (no son datos ni errores) que preceden a la
 * respuesta hex y hay que descartar antes de parsear: `SEARCHING...` aparece
 * mientras el adaptador auto-detecta el protocolo del bus en el primer comando;
 * `BUS INIT`/`BUS INIT...` en protocolos lentos (ISO 9141/KWP). Si no se quitan,
 * sus letras (E/A/C son dígitos hex) corrompen el parseo ("unparseable hex").
 */
const ELM327_NOISE = /SEARCHING\.*|BUS ?INIT\.*/g;

/** Drop the prompt onward and the ELM327 info noise; one entry per non-empty line, without spaces. */
function responseLines(upperText: string): string[] {
  const promptIndex = upperText.indexOf(ELM327_PROMPT);
  const body = promptIndex >= 0 ? upperText.slice(0, promptIndex) : upperText;
  return body
    .replace(ELM327_NOISE, '')
    .split(/[\r\n]+/)
    .map((l) => l.replace(/[ \t]/g, ''))
    .filter((l) => l.length > 0);
}

/** Auditoría P1-1 — una respuesta con la ECU que la envió (CAN-ID de respuesta) o null sin cabeceras (ATH0). */
export interface EcuMessage {
  readonly ecu: string | null;
  readonly data: Buffer;
}

/** Trama con cabecera (ATH1/ATS0): CAN-ID 11 bit de respuesta 7E8-7EF o 29 bit 18DAF1xx, PCI y datos. */
const HEADER_FRAME = /^(7E[89A-F]|18DAF1[0-9A-F]{2})((?:[0-9A-F]{2}){2,})$/;

/**
 * Auditoría P1-1 — respuestas de una o varias ECU. Si TODAS las líneas llevan
 * cabecera CAN se reensambla ISO-TP por CAN-ID (SF/FF/CF, relleno recortado) y
 * se ordena por CAN-ID (7E8 = motor primero). Si no (ATH0, trazas antiguas,
 * adaptador que rechazó ATH1) se cae a splitElm327Responses con `ecu: null`.
 */
export function parseElm327Messages(text: string): EcuMessage[] {
  const upper = text.toUpperCase().replace(CONTROL_BYTES, '');
  for (const [, pattern, message] of ERROR_TOKENS) {
    if (pattern.test(upper)) throw new Elm327Error(message);
  }
  const lines = responseLines(upper);
  const parsed = lines.map((l) => HEADER_FRAME.exec(l));
  if (lines.length === 0 || parsed.some((m) => m === null || !/^[012]/.test(m[2]))) {
    return splitElm327Responses(text).map((data) => ({ ecu: null, data }));
  }
  const byEcu = new Map<string, { expected: number; bytes: number[] }>();
  const done: EcuMessage[] = [];
  for (const m of parsed as RegExpExecArray[]) {
    const ecu = m[1];
    const b = Buffer.from(m[2], 'hex');
    const type = b[0] >> 4;
    if (type === 0) {
      const len = b[0] & 0x0f;
      if (len === 0 || len > b.length - 1) throw new Elm327Error(`ELM327: invalid single frame from ${ecu}.`);
      done.push({ ecu, data: b.slice(1, 1 + len) });
    } else if (type === 1) {
      byEcu.set(ecu, { expected: ((b[0] & 0x0f) << 8) | b[1], bytes: [...b.slice(2)] });
    } else {
      const acc = byEcu.get(ecu);
      if (!acc) throw new Elm327Error(`ELM327: consecutive frame without first frame from ${ecu}.`);
      acc.bytes.push(...b.slice(1));
    }
  }
  for (const [ecu, acc] of byEcu) {
    if (acc.bytes.length < acc.expected) {
      throw new Elm327Error(`ELM327: incomplete multi-frame response from ${ecu} (${acc.bytes.length}/${acc.expected} bytes).`);
    }
    done.push({ ecu, data: Buffer.from(acc.bytes.slice(0, acc.expected)) });
  }
  return done.sort((a, b) => ((a.ecu as string) < (b.ecu as string) ? -1 : (a.ecu as string) > (b.ecu as string) ? 1 : 0));
}
