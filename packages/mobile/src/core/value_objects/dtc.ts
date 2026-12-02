/**
 * SPEC 0046 — códigos de diagnóstico (DTC) OBD-II, SAE J2012 / ISO 15031-6.
 * Dominio puro: decodificación de bytes y parseo de respuestas de modos 03/07/0A y 02.
 */

export type DtcSystem = 'P' | 'C' | 'B' | 'U';
/** stored = confirmado (modo 03), pending = pendiente (modo 07). */
export type DtcStatus = 'stored' | 'pending';

export interface Dtc {
  readonly code: string; // 'P0301'
  readonly system: DtcSystem;
  /** Genérico SAE (texto propio en el catálogo) frente a específico del fabricante. */
  readonly generic: boolean;
}

const SYSTEMS: readonly DtcSystem[] = ['P', 'C', 'B', 'U'];

/** Dos bytes A B → 'P0301'. Bits 7-6 de A = sistema, 5-4 = primer dígito, resto = 3 nibbles. */
export function decodeDtcBytes(a: number, b: number): Dtc {
  const system = SYSTEMS[(a >> 6) & 0x03];
  const d1 = (a >> 4) & 0x03;
  const rest = ((a & 0x0f) << 8) | b;
  const code = `${system}${d1}${rest.toString(16).toUpperCase().padStart(3, '0')}`;
  return { code, system, generic: isGenericDtc(system, d1, code) };
}

/** J2012: x0xxx genérico en todos los sistemas; P2xxx y P34xx-P39xx también; el resto, fabricante. */
function isGenericDtc(system: DtcSystem, d1: number, code: string): boolean {
  if (d1 === 0) return true;
  if (system !== 'P') return false;
  return d1 === 2 || (d1 === 3 && code[2] >= '4');
}

/** Inversa de decodeDtcBytes (para tests y freeze frame). */
export function encodeDtc(code: string): [number, number] {
  const m = /^([PCBU])([0-3])([0-9A-F]{3})$/.exec(code);
  if (!m) throw new Error(`Invalid DTC "${code}"`);
  const rest = parseInt(m[3], 16);
  const a = (SYSTEMS.indexOf(m[1] as DtcSystem) << 6) | (Number(m[2]) << 4) | (rest >> 8);
  return [a, rest & 0xff];
}

/**
 * Respuestas de modo 03/07/0A (una por ECU o línea). CAN antepone un byte de
 * número de DTC (`43 NN A B …`, longitud par); los protocolos antiguos no (`43 A B A B A B`,
 * longitud impar, relleno 0000). Se descartan los 0000, se deduplica, se respeta el orden.
 * @param serviceResponse 0x43 (03), 0x47 (07) o 0x4A (0A).
 */
export function parseDtcResponses(responses: readonly Buffer[], serviceResponse: number): Dtc[] {
  const seen = new Set<string>();
  const out: Dtc[] = [];
  for (const r of responses) {
    if (r.length === 0 || r[0] !== serviceResponse) {
      throw new DtcParseError(`Unexpected DTC response ${r.toString('hex')} (expected 0x${serviceResponse.toString(16)})`);
    }
    const start = r.length % 2 === 0 ? 2 : 1; // CAN: [SID, count, pares…]
    for (let i = start; i + 1 < r.length; i += 2) {
      if (r[i] === 0 && r[i + 1] === 0) continue;
      const dtc = decodeDtcBytes(r[i], r[i + 1]);
      if (!seen.has(dtc.code)) {
        seen.add(dtc.code);
        out.push(dtc);
      }
    }
  }
  return out;
}

export class DtcParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DtcParseError';
    Object.setPrototypeOf(this, DtcParseError.prototype);
  }
}

/** Modo 02 PID 02: DTC que provocó la captura del freeze frame, o null si `0000` (no hay). */
export function parseFreezeFrameDtc(response: Buffer): Dtc | null {
  if (response.length < 5 || response[0] !== 0x42 || response[1] !== 0x02) {
    throw new DtcParseError(`Unexpected freeze-frame DTC response ${response.toString('hex')}`);
  }
  const a = response[3];
  const b = response[4];
  return a === 0 && b === 0 ? null : decodeDtcBytes(a, b);
}

/** Modo 02 `42 PID FRAME datos…` → los datos (mismo formato que modo 01). */
export function parseFreezeFrameData(response: Buffer, pid: number): Buffer {
  if (response.length < 4 || response[0] !== 0x42 || response[1] !== pid) {
    throw new DtcParseError(`Unexpected freeze-frame response ${response.toString('hex')} for PID ${pid}`);
  }
  return response.slice(3);
}
