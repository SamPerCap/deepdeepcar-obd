import { ProtocolError } from '@/core/exceptions/protocol_error';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';

/**
 * Codec puro de lecturas crudas sobre IDeviceConnector.send (SPEC 0033):
 * OBD-II Mode 01 (mismo camino que ObdPidScanner) y UDS 0x22 sin codec de
 * DIDs (para DIDs fuera del MapDidCodec, gap documentado en
 * uds_did_scanner.ts). Sin estado, sin IO: los servicios componen
 * build* -> connector.send -> parse*.
 *
 * NOTA DRY (decisión de diseño 0033): ObdPidScanner conserva su propia
 * validación (exige >=4 data bytes de máscara de soporte; aquí basta 1) y
 * es copia verbatim del backend excluida de cobertura — no se toca.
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
 * Valida eco Mode 01 (0x41 + pid, >=1 data byte) y devuelve los data bytes.
 * connector.send ya entrega bytes UDS decodificados (decodeElm327ToUds);
 * NO DATA y demás tokens del adaptador rechazan antes como Elm327Error.
 */
export function parseMode01Response(resp: Buffer, pid: number): Buffer {
  if (resp.length < 3 || resp[0] !== MODE_01_RESPONSE || resp[1] !== pid) {
    throw new ProtocolError(
      `Unexpected Mode 01 response for PID 0x${pid.toString(16).toUpperCase().padStart(2, '0')}.`
    );
  }
  return resp.slice(2);
}

/** 'ABCD' -> [0xAB, 0xCD]. El llamador valida antes el formato 4-hex. */
export function didToBytes(code: string): readonly [number, number] {
  const value = parseInt(code, 16);
  return [(value >> 8) & 0xff, value & 0xff];
}

/** DID crudo -> Buffer [0x22, hi, lo]. */
export function buildUdsReadRequest(hi: number, lo: number): Buffer {
  return Buffer.from([UDS_READ_REQUEST, hi, lo]);
}

/**
 * Valida una respuesta UDS 0x22 cruda: 0x7F -> UDSNegativeResponseError
 * (passthrough de negativas del codec ELM327); eco 0x62+DID y >=1 byte de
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
