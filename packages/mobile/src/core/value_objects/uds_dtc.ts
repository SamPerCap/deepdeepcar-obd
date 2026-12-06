import { decodeDtcBytes, type Dtc } from '@/core/value_objects/dtc';

/**
 * SPEC 0063 RF1 — UDS ReadDTCInformation (service 0x19) answers, ISO 14229-1.
 *
 * `19 02 <mask>` → `59 02 <availabilityMask> (DTC_high DTC_mid DTC_low status)*`; `19 0A` → `59 0A`
 * with the same record layout. A 3-byte UDS DTC on OBD-on-UDS / VAG = the 2-byte SAE code (same bit
 * layout as modes 03/07, SAE J2012) + a failure-type byte (ISO 15031-6 FTB): «B1234-1B».
 * VAG's own 5-digit fault numbers are lookup tables, not a formula: not decoded (out of scope).
 */

/**
 * DTC status bits, ISO 14229-1 Annex D.2 (DTCStatusMask):
 * bit 0 testFailed, 1 testFailedThisOperationCycle, 2 pendingDTC, 3 confirmedDTC,
 * 4 testNotCompletedSinceLastClear, 5 testFailedSinceLastClear, 6 testNotCompletedThisOperationCycle,
 * 7 warningIndicatorRequested.
 */
export interface UdsDtcStatus {
  readonly testFailed: boolean;
  readonly testFailedThisCycle: boolean;
  readonly pending: boolean;
  readonly confirmed: boolean;
  readonly testNotCompletedSinceClear: boolean;
  readonly testFailedSinceClear: boolean;
  readonly testNotCompletedThisCycle: boolean;
  readonly warningIndicatorRequested: boolean;
}

export function decodeUdsDtcStatus(byte: number): UdsDtcStatus {
  const bit = (n: number): boolean => ((byte >> n) & 1) === 1;
  return {
    testFailed: bit(0),
    testFailedThisCycle: bit(1),
    pending: bit(2),
    confirmed: bit(3),
    testNotCompletedSinceClear: bit(4),
    testFailedSinceClear: bit(5),
    testNotCompletedThisCycle: bit(6),
    warningIndicatorRequested: bit(7)
  };
}

export interface UdsDtc {
  /** «P0301-00»: SAE code + failure-type byte in hex. */
  readonly code: string;
  /** The SAE part, decoded like modes 03/07 (system, generic). */
  readonly sae: Dtc;
  readonly failureType: number;
  /** The 3 raw DTC bytes, needed to ask `19 06 <DTC> FF`. */
  readonly bytes: readonly [number, number, number];
  readonly statusByte: number;
  readonly status: UdsDtcStatus;
}

export interface UdsDtcList {
  readonly availabilityMask: number;
  readonly dtcs: readonly UdsDtc[];
}

export class UdsDtcParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UdsDtcParseError';
    Object.setPrototypeOf(this, UdsDtcParseError.prototype);
  }
}

const hex2 = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');

/** 3 DTC bytes → «B1234-1B». */
export function udsDtcCode(dtc3: readonly [number, number, number]): string {
  return `${decodeDtcBytes(dtc3[0], dtc3[1]).code}-${hex2(dtc3[2])}`;
}

/** Sub-functions whose answer is a DTC + status list. */
const LIST_SUBFUNCTIONS = new Set([0x02, 0x0a]);

/**
 * Parses `59 02` / `59 0A`. A record count that does not divide into 4-byte records means the
 * answer was cut (e.g. the adapter dropped a frame): rejected rather than half-read.
 */
export function parseUdsDtcList(bytes: readonly number[] | Buffer): UdsDtcList {
  const b = [...bytes];
  if (b.length < 3 || b[0] !== 0x59 || !LIST_SUBFUNCTIONS.has(b[1])) {
    throw new UdsDtcParseError(`Unexpected ReadDTCInformation answer ${b.map(hex2).join('')}`);
  }
  const records = b.slice(3);
  if (records.length % 4 !== 0) {
    throw new UdsDtcParseError(`Truncated DTC list: ${records.length} bytes after the availability mask`);
  }
  const dtcs: UdsDtc[] = [];
  for (let i = 0; i < records.length; i += 4) {
    const dtc3: [number, number, number] = [records[i], records[i + 1], records[i + 2]];
    const statusByte = records[i + 3];
    dtcs.push({
      code: udsDtcCode(dtc3),
      sae: decodeDtcBytes(dtc3[0], dtc3[1]),
      failureType: dtc3[2],
      bytes: dtc3,
      statusByte,
      status: decodeUdsDtcStatus(statusByte)
    });
  }
  return { availabilityMask: b[2], dtcs };
}

/**
 * A DTC the unit actually saw failing: testFailed, this cycle, pending, confirmed or failed since the
 * last clear (bits 0-3, 5). A record with only «test not completed» bits has nothing to report.
 */
export function isActiveUdsDtc(status: UdsDtcStatus): boolean {
  return status.testFailed || status.testFailedThisCycle || status.pending || status.confirmed || status.testFailedSinceClear;
}
