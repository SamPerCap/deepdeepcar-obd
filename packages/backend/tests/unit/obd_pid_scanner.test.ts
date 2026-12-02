import { ObdPidScanner } from '@/infrastructure/obd_pid_scanner';
import { IDeviceConnector } from '@/core/interfaces/device_connector';
import { ProtocolError } from '@/core/exceptions/protocol_error';
import {
  PID_SUPPORT_00,
  PID_SUPPORT_20,
  PID_SUPPORT_ALL_SET,
  PID_SUPPORT_ALL_CLEAR,
  PID_SUPPORT_WRONG_ECHO,
  PID_SUPPORT_TOO_SHORT
} from '../mocks/discovery_responses';

function buildMockConnector(): { send: jest.Mock; connector: IDeviceConnector } {
  const send = jest.fn();
  const connector = { connect: jest.fn(), disconnect: jest.fn(), isConnected: jest.fn(), send } as unknown as IDeviceConnector;
  return { send, connector };
}

/** Expected PID set for PID_SUPPORT_00 = 41 00 BE 1F A8 13 (design doc S5/CA1). */
const EXPECTED_BLOCK_00_PIDS = [
  0x01, 0x03, 0x04, 0x05, 0x06, 0x07, // 0xBE = 1011 1110
  0x0c, 0x0d, 0x0e, 0x0f, 0x10, // 0x1F = 0001 1111 (5 bits: PIDs 0x0C..0x10)
  0x11, 0x13, 0x15, // 0xA8 = 1010 1000
  0x1c, 0x1f, 0x20 // 0x13 = 0001 0011 (bit for 0x20 SET -> continuation)
];

describe('ObdPidScanner (design doc S5)', () => {
  describe('CA1: bitmask parsing + continuation', () => {
    it('CA1: 41 00 BE 1F A8 13 -> returns the documented PID set and follows to 01 20', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(PID_SUPPORT_00).mockResolvedValueOnce(PID_SUPPORT_20);
      const scanner = new ObdPidScanner(connector);

      const pids = await scanner.scanSupportedPids();

      expect(pids).toEqual(expect.arrayContaining(EXPECTED_BLOCK_00_PIDS));
      expect(pids.length).toBe(EXPECTED_BLOCK_00_PIDS.length);
      expect(send).toHaveBeenCalledTimes(2);
      expect(send.mock.calls[0][0].equals(Buffer.from([0x01, 0x00]))).toBe(true);
      expect(send.mock.calls[1][0].equals(Buffer.from([0x01, 0x20]))).toBe(true);
    });

    it('returns PIDs in ascending unique order', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(PID_SUPPORT_00).mockResolvedValueOnce(PID_SUPPORT_20);
      const scanner = new ObdPidScanner(connector);

      const pids = await scanner.scanSupportedPids();

      const sorted = [...pids].sort((a, b) => a - b);
      expect(pids).toEqual(sorted);
      expect(new Set(pids).size).toBe(pids.length);
    });

    it('stops after 01 20 because its continuation bit (for 0x40) is clear', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(PID_SUPPORT_00).mockResolvedValueOnce(PID_SUPPORT_20);
      const scanner = new ObdPidScanner(connector);

      await scanner.scanSupportedPids();

      expect(send).toHaveBeenCalledTimes(2); // never sent 01 40
    });
  });

  describe('bitmask edge cases', () => {
    it('all-1s block: all 32 PIDs in the block are supported, including the continuation bit', async () => {
      const { send, connector } = buildMockConnector();
      // All-1s block at base 0x00 sets the continuation bit (0x20), so the scan
      // follows to `01 20`; that response must echo 0x20 (PID_SUPPORT_20), not 0x00.
      send.mockResolvedValueOnce(PID_SUPPORT_ALL_SET).mockResolvedValueOnce(PID_SUPPORT_20);
      const scanner = new ObdPidScanner(connector);

      const pids = await scanner.scanSupportedPids();

      // base=0x00: PIDs 0x01..0x20 all set (32 PIDs)
      for (let pid = 0x01; pid <= 0x20; pid++) {
        expect(pids).toContain(pid);
      }
      expect(send).toHaveBeenCalledTimes(2); // followed continuation to 01 20, which is all-clear
    });

    it('all-0s block: no PIDs supported and scan stops immediately (no continuation)', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(PID_SUPPORT_ALL_CLEAR);
      const scanner = new ObdPidScanner(connector);

      const pids = await scanner.scanSupportedPids();

      expect(pids).toEqual([]);
      expect(send).toHaveBeenCalledTimes(1);
    });
  });

  describe('protocol errors', () => {
    it('throws ProtocolError when the response echo does not match the requested base', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(PID_SUPPORT_WRONG_ECHO);
      const scanner = new ObdPidScanner(connector);

      await expect(scanner.scanSupportedPids()).rejects.toBeInstanceOf(ProtocolError);
    });

    it('throws ProtocolError when the response is shorter than 6 bytes', async () => {
      const { send, connector } = buildMockConnector();
      send.mockResolvedValueOnce(PID_SUPPORT_TOO_SHORT);
      const scanner = new ObdPidScanner(connector);

      await expect(scanner.scanSupportedPids()).rejects.toBeInstanceOf(ProtocolError);
    });
  });

  describe('CA7-style abort (mirrors DID scanner)', () => {
    it('an already-aborted signal returns an empty result without calling send', async () => {
      const { send, connector } = buildMockConnector();
      const scanner = new ObdPidScanner(connector);
      const controller = new AbortController();
      controller.abort();

      const pids = await scanner.scanSupportedPids(controller.signal);

      expect(pids).toEqual([]);
      expect(send).not.toHaveBeenCalled();
    });

    it('aborting after the first block returns codes discovered so far, without throwing', async () => {
      const { send, connector } = buildMockConnector();
      const controller = new AbortController();
      send.mockImplementationOnce(async () => {
        controller.abort();
        return PID_SUPPORT_00; // continuation bit set, but signal now aborted
      });
      const scanner = new ObdPidScanner(connector);

      const pids = await scanner.scanSupportedPids(controller.signal);

      expect(pids.length).toBeGreaterThan(0);
      expect(send).toHaveBeenCalledTimes(1); // never sent 01 20 because aborted before the loop's next check
    });
  });

  describe('base cap', () => {
    it('stops sending after base 0xC0 even if its continuation bit were set', async () => {
      const { send, connector } = buildMockConnector();
      // 6 consecutive all-set blocks: 00,20,40,60,80,A0,C0 -> 7 requests, then stop (base>=0xC0)
      send.mockResolvedValue(PID_SUPPORT_ALL_SET);
      // override echo byte per call is not necessary because assertion only checks base+0x41 vs sent base;
      // ObdPidScanner reads resp[1] as echo -- PID_SUPPORT_ALL_SET always echoes 0x00, so use a manual sequence instead.
      send.mockReset();
      const bases = [0x00, 0x20, 0x40, 0x60, 0x80, 0xa0, 0xc0];
      for (const base of bases) {
        send.mockResolvedValueOnce(Buffer.from([0x41, base, 0xff, 0xff, 0xff, 0xff]));
      }
      const scanner = new ObdPidScanner(connector);

      await scanner.scanSupportedPids();

      expect(send).toHaveBeenCalledTimes(bases.length);
    });
  });
});
