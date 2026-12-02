import { ProtocolError } from '@/core/exceptions/protocol_error';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';

/**
 * Pure codec for raw reads over IDeviceConnector.send (SPEC 0033):
 * OBD-II Mode 01 (same path as ObdPidScanner) and UDS 0x22 without a DID
 * codec (for DIDs outside the MapDidCodec, gap documented in
 * uds_did_scanner.ts). Stateless, no IO: the services compose
 * build* -> connector.send -> parse*.
 *
 * DRY NOTE (design decision 0033): ObdPidScanner keeps its own
 * validation (requires >=4 data bytes of support mask; here 1 is enough) and
 * is a verbatim backend copy excluded from coverage - not touched.
 */

export const MODE_01_REQUEST = 0x01;
export const MODE_01_RESPONSE = 0x41;
export const UDS_READ_REQUEST = 0x22;
export const UDS_READ_RESPONSE = 0x62;
const UDS_NEGATIVE = 0x7f;

/** PID 0x0C -> Buffer [0x01, 0x0C]. */
export function buildMode01Request(pid: number): Buffer {
  return Buffer.from([MODE_01_REQUEST, pid]);
}

/**
 * Validates the Mode 01 echo (0x41 + pid, >=1 data byte) and returns the data bytes.
 * connector.send already delivers decoded UDS bytes (decodeElm327ToUds);
 * NO DATA and other adapter tokens reject earlier as Elm327Error.
 */
export function parseMode01Response(resp: Buffer, pid: number): Buffer {
  if (resp.length < 3 || resp[0] !== MODE_01_RESPONSE || resp[1] !== pid) {
    throw new ProtocolError(
      `Unexpected Mode 01 response for PID 0x${pid.toString(16).toUpperCase().padStart(2, '0')}.`
    );
  }
  return resp.slice(2);
}

/** 'ABCD' -> [0xAB, 0xCD]. The caller validates the 4-hex format beforehand. */
export function didToBytes(code: string): readonly [number, number] {
  const value = parseInt(code, 16);
  return [(value >> 8) & 0xff, value & 0xff];
}

/** DID crudo -> Buffer [0x22, hi, lo]. */
export function buildUdsReadRequest(hi: number, lo: number): Buffer {
  return Buffer.from([UDS_READ_REQUEST, hi, lo]);
}

/**
 * Validates a raw UDS 0x22 response: 0x7F -> UDSNegativeResponseError
 * (passthrough of negatives from the ELM327 codec); echo 0x62+DID and >=1 byte of
 * payload -> payload; resto -> ProtocolError.
 */
export function parseUdsReadResponse(resp: Buffer, hi: number, lo: number): Buffer {
  if (resp.length >= 3 && resp[0] === UDS_NEGATIVE) {
    throw new UDSNegativeResponseError(resp[1], resp[2]);
  }
  if (resp.length < 4 || resp[0] !== UDS_READ_RESPONSE || resp[1] !== hi || resp[2] !== lo) {
    throw new ProtocolError('Unexpected raw UDS 0x22 response (bad echo or missing payload).');
  }
  return resp.slice(3);
}
