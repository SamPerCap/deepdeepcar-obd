/**
 * SPEC 0063 RF5 — OBD mode 06 (on-board monitoring test results), SAE J1979 / ISO 15031-5.
 *
 * `06 00` (and 20, 40 … E0) → `46 <base> A B C D`: bit 7 of A = MID base+1 … bit 0 of D = MID base+0x20,
 * which also says the next bitmap exists. `06 <MID>` → `46` + one 9-byte block per test:
 * MID, TID, Unit-and-Scaling id, value (2), min (2), max (2). Pass = min ≤ value ≤ max.
 */

/** One Unit-and-Scaling id: raw (2 bytes, two's complement when signed) × scale + offset. */
interface Uas {
  readonly signed: boolean;
  readonly scale: number;
  readonly unit: string;
  readonly offset?: number;
}

/**
 * Subset of SAE J1979 Appendix E (0x01-0x41 unsigned, 0x81-0x9D signed). Factors written from the
 * standard's table and cross-checked against python-OBD's `obd/UnitsAndScaling.py` (UAS_IDS); no code
 * copied. 0x2E (boolean) is decoded as 0/1. Ids outside the subset → value shown raw («sin escala»).
 */
const u = (scale: number, unit: string, offset?: number): Uas => ({ signed: false, scale, unit, ...(offset !== undefined ? { offset } : {}) });
const s = (scale: number, unit: string): Uas => ({ signed: true, scale, unit });
export const UAS_TABLE: Readonly<Record<number, Uas>> = {
  0x01: u(1, ''), 0x02: u(0.1, ''), 0x03: u(0.01, ''), 0x04: u(0.001, ''), 0x05: u(0.0000305, ''), 0x06: u(0.000305, ''),
  0x07: u(0.25, 'rpm'), 0x08: u(0.01, 'km/h'), 0x09: u(1, 'km/h'), 0x0a: u(0.122, 'mV'), 0x0b: u(0.001, 'V'), 0x0c: u(0.01, 'V'),
  0x0d: u(0.00390625, 'mA'), 0x0e: u(0.001, 'A'), 0x0f: u(0.01, 'A'), 0x10: u(1, 'ms'), 0x11: u(100, 'ms'), 0x12: u(1, 's'),
  0x13: u(1, 'mΩ'), 0x14: u(1, 'Ω'), 0x15: u(1, 'kΩ'), 0x16: u(0.1, '°C', -40), 0x17: u(0.01, 'kPa'), 0x18: u(0.0117, 'kPa'),
  0x19: u(0.079, 'kPa'), 0x1a: u(1, 'kPa'), 0x1b: u(10, 'kPa'), 0x1c: u(0.01, '°'), 0x1d: u(0.5, '°'), 0x1e: u(0.0000305, 'λ'),
  0x1f: u(0.05, ''), 0x20: u(0.00390625, ''), 0x21: u(1, 'mHz'), 0x22: u(1, 'Hz'), 0x23: u(1, 'kHz'), 0x24: u(1, ''),
  0x25: u(1, 'km'), 0x26: u(0.1, 'mV/ms'), 0x27: u(0.01, 'g/s'), 0x28: u(1, 'g/s'), 0x29: u(0.25, 'Pa/s'), 0x2a: u(0.001, 'kg/h'),
  0x2b: u(1, ''), 0x2c: u(0.01, 'g'), 0x2d: u(0.01, 'mg'), 0x2e: u(1, ''), 0x2f: u(0.01, '%'), 0x30: u(0.001526, '%'),
  0x31: u(0.001, 'L'), 0x32: u(0.0000305, 'in'), 0x33: u(0.00024414, ''), 0x34: u(1, 'min'), 0x35: u(10, 'ms'), 0x36: u(0.01, 'g'),
  0x37: u(0.1, 'g'), 0x38: u(1, 'g'), 0x39: u(0.01, '%', -327.68), 0x3a: u(0.001, 'g'), 0x3b: u(0.0001, 'g'), 0x3c: u(0.1, 'µs'),
  0x3d: u(0.01, 'mA'), 0x3e: u(0.00006103516, 'mm²'), 0x3f: u(0.01, 'L'), 0x40: u(1, 'ppm'), 0x41: u(0.01, 'µA'),
  0x81: s(1, ''), 0x82: s(0.1, ''), 0x83: s(0.01, ''), 0x84: s(0.001, ''), 0x85: s(0.0000305, ''), 0x86: s(0.000305, ''),
  0x87: s(1, 'ppm'), 0x8a: s(0.122, 'mV'), 0x8b: s(0.001, 'V'), 0x8c: s(0.01, 'V'), 0x8d: s(0.00390625, 'mA'), 0x8e: s(0.001, 'A'),
  0x90: s(1, 'ms'), 0x96: s(0.1, '°C'), 0x99: s(0.1, 'kPa'), 0x9c: s(0.01, '°'), 0x9d: s(0.5, '°')
};

/** Scaled value of a 2-byte raw under `uasId`; null scale info = raw value, no unit. */
export function scaleUas(uasId: number, raw: number): { value: number; unit: string; scaled: boolean } {
  const uas = UAS_TABLE[uasId];
  if (!uas) return { value: raw, unit: '', scaled: false };
  if (uasId === 0x2e) return { value: raw !== 0 ? 1 : 0, unit: '', scaled: true };
  const n = uas.signed && raw >= 0x8000 ? raw - 0x10000 : raw;
  return { value: n * uas.scale + (uas.offset ?? 0), unit: uas.unit, scaled: true };
}

export interface MonitorTest {
  readonly mid: number;
  readonly tid: number;
  readonly uasId: number;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly unit: string;
  /** false when the UAS id is outside the subset: the three numbers are raw. */
  readonly scaled: boolean;
  readonly pass: boolean;
}

export class MonitorParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MonitorParseError';
    Object.setPrototypeOf(this, MonitorParseError.prototype);
  }
}

const hex2 = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');

/** True for a bitmap MID (00, 20, 40 … E0): it lists support, it is not a test. */
export function isMonitorBitmapMid(mid: number): boolean {
  return mid % 0x20 === 0;
}

/**
 * `46 <base> A B C D` → the MIDs it marks as supported (base+1 … base+0x20, the last one being the
 * next bitmap when set).
 */
export function parseMonitorBitmap(response: readonly number[] | Buffer, base: number): number[] {
  const b = [...response];
  if (b.length < 6 || b[0] !== 0x46 || b[1] !== base) {
    throw new MonitorParseError(`Unexpected mode 06 bitmap ${b.map(hex2).join('')} for MID ${hex2(base)}`);
  }
  const mids: number[] = [];
  for (let i = 0; i < 32; i++) {
    if ((b[2 + (i >> 3)] >> (7 - (i & 7))) & 1) mids.push(base + i + 1);
  }
  return mids;
}

/** `46` + N × 9-byte blocks → tests. A length that is not 1 + 9·N means a cut answer: rejected. */
export function parseMonitorResults(response: readonly number[] | Buffer): MonitorTest[] {
  const b = [...response];
  if (b.length < 1 || b[0] !== 0x46 || (b.length - 1) % 9 !== 0) {
    throw new MonitorParseError(`Unexpected mode 06 answer ${b.map(hex2).join('')}`);
  }
  const tests: MonitorTest[] = [];
  for (let i = 1; i < b.length; i += 9) {
    const [mid, tid, uasId, vh, vl, minh, minl, maxh, maxl] = b.slice(i, i + 9);
    const value = scaleUas(uasId, (vh << 8) | vl);
    const min = scaleUas(uasId, (minh << 8) | minl).value;
    const max = scaleUas(uasId, (maxh << 8) | maxl).value;
    tests.push({ mid, tid, uasId, value: value.value, min, max, unit: value.unit, scaled: value.scaled, pass: min <= value.value && value.value <= max });
  }
  return tests;
}

/** Spanish name of a monitor id (MID); manufacturer-defined TIDs are not named. */
export function monitorName(mid: number): string {
  if (mid >= 0x01 && mid <= 0x10) return `Sonda lambda banco ${((mid - 1) >> 2) + 1} sensor ${((mid - 1) & 3) + 1}`;
  if (mid >= 0x21 && mid <= 0x24) return `Catalizador banco ${mid - 0x20}`;
  if (mid >= 0x35 && mid <= 0x38) return `Distribución variable banco ${mid - 0x34}`;
  const evap: Readonly<Record<number, string>> = {
    0x39: 'Sistema de vapores (EVAP): tapón abierto / fuga de 0,150″',
    0x3a: 'Sistema de vapores (EVAP): fuga de 0,090″',
    0x3b: 'Sistema de vapores (EVAP): fuga de 0,040″',
    0x3c: 'Sistema de vapores (EVAP): fuga de 0,020″',
    0x3d: 'Caudal de purga del canister'
  };
  if (evap[mid]) return evap[mid];
  if (mid >= 0x41 && mid <= 0x50) return `Calentador de la sonda lambda banco ${((mid - 0x41) >> 2) + 1} sensor ${((mid - 0x41) & 3) + 1}`;
  if (mid === 0xa1) return 'Fallos de encendido (general)';
  if (mid >= 0xa2 && mid <= 0xad) return `Fallos de encendido cilindro ${mid - 0xa1}`;
  return `Monitor ${hex2(mid)}`;
}
