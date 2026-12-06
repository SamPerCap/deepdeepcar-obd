import { ConnectionError } from '@/core/exceptions/connection_error';
import { ENGINE_ECU_ADDRESS } from '@/core/constants/ecu_names';
import { logWarn } from '@/lib/logger';
import { errorMeta } from '@/lib/error_meta';

/**
 * SPEC 0061 RF5: identification DIDs read per unit (research note §3.3). F18C (serial) and
 * F17C (FAZIT) identify the car and are never read here.
 */
export const IDENTIFICATION_DIDS = {
  partNumber: 0xf187,
  softwareVersion: 0xf189,
  hardwareNumber: 0xf191,
  systemName: 0xf197,
  odxFile: 0xf19e
} as const;

export type IdentificationTextField = keyof typeof IDENTIFICATION_DIDS;

/** What a unit told about itself. Absent fields = the unit did not answer them (NRC, timeout, adapter). */
export interface UnitIdentification {
  readonly ecuAddress: string;
  readonly readAt: number;
  readonly partNumber?: string;
  readonly softwareVersion?: string;
  readonly hardwareNumber?: string;
  readonly systemName?: string;
  readonly odxFile?: string;
  /** Engine only, mode 09 04 / 06 / 0A. */
  readonly calibrationIds?: readonly string[];
  readonly cvns?: readonly string[];
  readonly ecuNameText?: string;
}

/**
 * Transport ports, each call its own mutex operation (the caller serialises them).
 * `readDid` returns the raw UDS answer; `readMode09` the ENGINE's mode 09 answer (broadcast).
 */
export interface IdentificationPorts {
  readDid(ecu: string, did: number): Promise<Buffer>;
  readMode09(infoType: number): Promise<Buffer>;
}

const POSITIVE_READ_DID = 0x62;
const POSITIVE_MODE_09 = 0x49;
const CALID_LENGTH = 16;
const CVN_LENGTH = 4;

/** ASCII identification text: drops NUL and non-printable bytes, trims spaces; empty → undefined. */
export function decodeIdentText(bytes: Buffer): string | undefined {
  const text = [...bytes]
    .filter((b) => b >= 0x20 && b < 0x7f)
    .map((b) => String.fromCharCode(b))
    .join('')
    .trim();
  return text.length > 0 ? text : undefined;
}

async function readText(ports: IdentificationPorts, ecu: string, did: number): Promise<string | undefined> {
  const hex = did.toString(16).toUpperCase();
  try {
    const resp = await ports.readDid(ecu, did);
    if (resp.length < 3 || resp[0] !== POSITIVE_READ_DID || ((resp[1] << 8) | resp[2]) !== did) return undefined; // NRC or foreign echo
    return decodeIdentText(resp.slice(3));
  } catch (error) {
    if (error instanceof ConnectionError) throw error;
    logWarn('unit_identification', 'identification DID not read', { ecu, did: hex, ...errorMeta(error) });
    return undefined;
  }
}

async function readMode09(ports: IdentificationPorts, infoType: number): Promise<Buffer | undefined> {
  try {
    const resp = await ports.readMode09(infoType);
    return resp.length >= 2 && resp[0] === POSITIVE_MODE_09 && resp[1] === infoType ? resp : undefined;
  } catch (error) {
    if (error instanceof ConnectionError) throw error;
    logWarn('unit_identification', 'mode 09 info type not read', { infoType, ...errorMeta(error) });
    return undefined;
  }
}

/** Mode 09 00 bitmap: info type n (1..0x20) is bit n-1 counted from the most significant bit. */
function advertised(bitmap: Buffer, infoType: number): boolean {
  const bit = infoType - 1;
  return bitmap.length >= 6 && ((bitmap[2 + (bit >> 3)] >> (7 - (bit & 7))) & 1) === 1;
}

/** Items after the "number of data items" byte, `size` bytes each. */
function items(resp: Buffer, size: number): Buffer[] {
  const out: Buffer[] = [];
  for (let i = 3; i + size <= resp.length; i += size) out.push(resp.slice(i, i + size));
  return out;
}

async function engineExtras(ports: IdentificationPorts): Promise<Partial<UnitIdentification>> {
  const bitmap = await readMode09(ports, 0x00);
  if (!bitmap) return {};
  const extras: { calibrationIds?: string[]; cvns?: string[]; ecuNameText?: string } = {};
  if (advertised(bitmap, 0x04)) {
    const resp = await readMode09(ports, 0x04);
    const ids = resp ? items(resp, CALID_LENGTH).map(decodeIdentText).filter((s): s is string => s !== undefined) : [];
    if (ids.length > 0) extras.calibrationIds = ids;
  }
  if (advertised(bitmap, 0x06)) {
    const resp = await readMode09(ports, 0x06);
    const cvns = resp ? items(resp, CVN_LENGTH).map((b) => b.toString('hex').toUpperCase()) : [];
    if (cvns.length > 0) extras.cvns = cvns;
  }
  if (advertised(bitmap, 0x0a)) {
    const resp = await readMode09(ports, 0x0a);
    const name = resp ? decodeIdentText(resp.slice(3)) : undefined;
    if (name) extras.ecuNameText = name;
  }
  return extras;
}

/**
 * SPEC 0061 RF5: identification card of one unit. Each DID is its own request; a field the
 * unit does not answer is left out (and logged), never guessed. The engine also gets CALID /
 * CVN / ECU name from mode 09 when `09 00` advertises them. Only a link loss propagates.
 */
export async function identifyUnit(ports: IdentificationPorts, ecu: string, now: () => number = Date.now): Promise<UnitIdentification> {
  const fields: Partial<Record<IdentificationTextField, string>> = {};
  for (const [field, did] of Object.entries(IDENTIFICATION_DIDS) as Array<[IdentificationTextField, number]>) {
    const value = await readText(ports, ecu, did);
    if (value !== undefined) fields[field] = value;
  }
  const extras = ecu.toUpperCase() === ENGINE_ECU_ADDRESS ? await engineExtras(ports) : {};
  return { ecuAddress: ecu.toUpperCase(), readAt: now(), ...fields, ...extras };
}
