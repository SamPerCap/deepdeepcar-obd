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
const ERROR_TOKENS: ReadonlyArray<readonly [string, string]> = [
  ['NO DATA', 'ELM327: NO DATA (no response from ECU)'],
  ['UNABLE TO CONNECT', 'ELM327: UNABLE TO CONNECT'],
  ['CAN ERROR', 'ELM327: CAN ERROR'],
  ['BUFFER FULL', 'ELM327: BUFFER FULL'],
  ['STOPPED', 'ELM327: STOPPED'],
  ['?', 'ELM327: unrecognized command (?)']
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
 * "62 00 93 18\r>" -> Buffer[0x62,0x00,0x93,0x18]; "5003\r\r>" -> [0x50,0x03];
 * "7F 22 31\r>" -> [0x7f,0x22,0x31] (negative-response PASSTHROUGH, no throw).
 * Detects ELM327 error tokens (throws Elm327Error). Throws on
 * odd-length/non-hex/empty.
 *
 * Scope note (SPEC 0011): each response is treated as a SINGLE frame — all
 * whitespace/CR/LF is stripped and the remaining hex is concatenated into one
 * Buffer. Multi-line ISO-TP reassembly (multi-frame CAN responses split across
 * several lines before the prompt) is out of scope here and is a future SPEC.
 */
export function decodeElm327ToUds(text: string): Buffer {
  const upper = text.toUpperCase();
  for (const [token, message] of ERROR_TOKENS) {
    if (upper.includes(token)) throw new Elm327Error(message);
  }
  const hex = stripToHex(upper);
  if (hex.length === 0) {
    throw new Elm327Error('ELM327: empty response (no hex payload).');
  }
  if (hex.length % 2 !== 0 || !/^[0-9A-F]+$/.test(hex)) {
    throw new Elm327Error(`ELM327: unparseable hex response "${text}".`);
  }
  return Buffer.from(hex, 'hex');
}

/** Returns matched error token, or null. */
export function findElm327ErrorToken(upperText: string): string | null {
  for (const [token] of ERROR_TOKENS) {
    if (upperText.includes(token)) return token;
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

/** Drop the prompt onward, the ELM327 info noise, then all whitespace. */
function stripToHex(upperText: string): string {
  const promptIndex = upperText.indexOf(ELM327_PROMPT);
  const body = promptIndex >= 0 ? upperText.slice(0, promptIndex) : upperText;
  return body.replace(ELM327_NOISE, '').replace(/[\r\n \t]/g, '');
}
