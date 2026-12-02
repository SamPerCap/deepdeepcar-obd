/**
 * NRC 0x78 (response pending) followed by the final answer in the same
 * exchange. Real case from a car bundle (2026-12-02): `220093` answered
 * "7E8037F2278\r7E8037F2231\r\r>" and the reader reported 0x78 instead of 0x31.
 */
import { parseElm327Messages, splitElm327Responses } from '@/infrastructure/ble/elm327_codec';
import { nrcMessage } from '@/core/constants/uds_nrc';

const bytes = (b: Buffer): number[] => [...b];

describe('response pending (NRC 0x78)', () => {
  it('with CAN headers keeps only the final answer of that ECU (real capture)', () => {
    const messages = parseElm327Messages('7E8037F2278\r7E8037F2231\r\r>');
    expect(messages).toHaveLength(1);
    expect(messages[0].ecu).toBe('7E8');
    expect(bytes(messages[0].data)).toEqual([0x7f, 0x22, 0x31]);
  });

  it('a positive final answer after pending wins', () => {
    const messages = parseElm327Messages('7E8037F2278\r7E80462009318\r\r>');
    expect(messages.map((m) => bytes(m.data))).toEqual([[0x62, 0x00, 0x93, 0x18]]);
  });

  it('pending from one ECU does not hide another ECU', () => {
    const messages = parseElm327Messages('7E8037F2278\r7E9037F2231\r\r>');
    expect(messages.map((m) => [m.ecu, bytes(m.data)])).toEqual([
      ['7E8', [0x7f, 0x22, 0x78]],
      ['7E9', [0x7f, 0x22, 0x31]]
    ]);
  });

  it('a lone pending frame is kept so the caller still sees NRC 0x78', () => {
    expect(bytes(parseElm327Messages('7E8037F2278\r\r>')[0].data)).toEqual([0x7f, 0x22, 0x78]);
  });

  it('without headers the final answer wins too', () => {
    expect(splitElm327Responses('7F2278\r7F2231\r\r>').map(bytes)).toEqual([[0x7f, 0x22, 0x31]]);
  });

  it('names NRC 0x78 instead of "unknown"', () => {
    expect(nrcMessage(0x78)).toBe('Response Pending');
    expect(nrcMessage(0x99)).toBe('Unknown UDS error code 0x99');
  });
});
