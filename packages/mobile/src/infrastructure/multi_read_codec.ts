import { ProtocolError } from '@/core/exceptions/protocol_error';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';
import { MODE_01_REQUEST, MODE_01_RESPONSE, UDS_READ_REQUEST, UDS_READ_RESPONSE } from '@/infrastructure/raw_read_codec';

/**
 * SPEC 0070 RF1 — pure codec for several codes in one request. The ELM327 sends a request as a
 * single CAN frame (7 data bytes), so mode 01 carries at most 6 PIDs and UDS 0x22 at most 3 DIDs.
 * The reply is `41 PID data PID data…` / `62 DID data DID data…`, usually multi-frame ISO-TP; it is
 * split by each code's known data length. An ECU leaves unsupported codes out, so an absent code is
 * not an error; anything that cannot be walked exactly is a ProtocolError.
 */
export const MAX_PIDS_PER_REQUEST = 6;
export const MAX_DIDS_PER_REQUEST = 3;

export type LengthOf = (id: number) => number | undefined;

const hex = (n: number, width: number): string => n.toString(16).toUpperCase().padStart(width, '0');

export function buildMultiPidRequest(pids: readonly number[]): Buffer {
  if (pids.length === 0 || pids.length > MAX_PIDS_PER_REQUEST) {
    throw new ProtocolError(`A mode 01 request carries 1-${MAX_PIDS_PER_REQUEST} PIDs, got ${pids.length}.`);
  }
  return Buffer.from([MODE_01_REQUEST, ...pids]);
}

export function buildMultiDidRequest(dids: readonly number[]): Buffer {
  if (dids.length === 0 || dids.length > MAX_DIDS_PER_REQUEST) {
    throw new ProtocolError(`A UDS 0x22 request carries 1-${MAX_DIDS_PER_REQUEST} DIDs, got ${dids.length}.`);
  }
  return Buffer.from([UDS_READ_REQUEST, ...dids.flatMap((d) => [(d >> 8) & 0xff, d & 0xff])]);
}

/** SPEC 0084: bytes ECUs and adapters fill the last CAN frame with. */
const PADDING_BYTES: ReadonlySet<number> = new Set([0x00, 0x55, 0xaa, 0xcc]);

/** True when `bytes` from `i` on is one repeated filler byte (at most a CAN frame's worth). */
function isPadding(bytes: Buffer, i: number): boolean {
  const rest = Array.from(bytes.slice(i));
  return rest.length > 0 && rest.length <= 7 && PADDING_BYTES.has(rest[0]) && rest.every((b) => b === rest[0]);
}

/** Walks `resp` after its service byte: id (idBytes wide), then lengthOf(id) data bytes, repeated. */
function split(resp: ArrayLike<number>, service: number, idBytes: 1 | 2, requested: readonly number[], lengthOf: LengthOf): Map<number, Buffer> {
  const bytes = Buffer.from(Array.from(resp));
  const label = idBytes === 1 ? 'PID' : 'DID';
  if (bytes.length < 1 + idBytes + 1 || bytes[0] !== service) {
    throw new ProtocolError(`Unexpected multi-${label} response (service byte or length).`);
  }
  const wanted = new Set(requested);
  const out = new Map<number, Buffer>();
  let i = 1;
  while (i < bytes.length) {
    // SPEC 0084: a filler tail is not a code, unless its byte could start a code still expected.
    if (out.size > 0 && isPadding(bytes, i) && !requested.some((r) => !out.has(r) && (idBytes === 1 ? r : r >> 8) === bytes[i])) break;
    if (i + idBytes > bytes.length) throw new ProtocolError(`Truncated multi-${label} response.`);
    const id = idBytes === 1 ? bytes[i] : (bytes[i] << 8) | bytes[i + 1];
    if (!wanted.has(id) || out.has(id)) throw new ProtocolError(`Multi-${label} response carries ${label} ${hex(id, idBytes * 2)} that was not requested once.`);
    const len = lengthOf(id);
    if (len === undefined || len < 1) throw new ProtocolError(`Unknown data length of ${label} ${hex(id, idBytes * 2)}.`);
    const start = i + idBytes;
    if (start + len > bytes.length) throw new ProtocolError(`Truncated multi-${label} response at ${label} ${hex(id, idBytes * 2)}.`);
    out.set(id, bytes.slice(start, start + len));
    i = start + len;
  }
  return out;
}

/** `41 0C 1A F8 0D 32` → {0x0C: 1AF8, 0x0D: 32}. */
export function parseMultiPidResponse(resp: ArrayLike<number>, pids: readonly number[], lengthOf: LengthOf): Map<number, Buffer> {
  return split(resp, MODE_01_RESPONSE, 1, pids, lengthOf);
}

/** `62 11BD 0E00 24FC 0190` → {0x11BD: 0E00, 0x24FC: 0190}; `7F 22 nn` → UDSNegativeResponseError. */
export function parseMultiDidResponse(resp: ArrayLike<number>, dids: readonly number[], lengthOf: LengthOf): Map<number, Buffer> {
  if (resp.length >= 3 && resp[0] === 0x7f) throw new UDSNegativeResponseError(resp[1], resp[2]);
  return split(resp, UDS_READ_RESPONSE, 2, dids, lengthOf);
}

function replyLength(ids: readonly number[], idBytes: number, lengthOf: LengthOf): number | null {
  let total = 1;
  for (const id of ids) {
    const len = lengthOf(id);
    if (len === undefined) return null;
    total += idBytes + len;
  }
  return total;
}

/** Bytes of the full reply when every PID answers; null if a length is unknown. */
export function multiPidReplyLength(pids: readonly number[], lengthOf: LengthOf): number | null {
  return replyLength(pids, 1, lengthOf);
}

export function multiDidReplyLength(dids: readonly number[], lengthOf: LengthOf): number | null {
  return replyLength(dids, 2, lengthOf);
}

/** CAN frames of an ISO-TP message of `len` bytes: single frame up to 7, else first frame (6) + 7 per consecutive frame. */
export function expectedFrames(len: number): number {
  return len <= 7 ? 1 : 1 + Math.ceil((len - 6) / 7);
}
