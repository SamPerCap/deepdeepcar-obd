import { IDeviceConnector } from '@/core/interfaces/device_connector';
import { IObdPidScanner } from '@/core/interfaces/obd_pid_scanner';
import { ProtocolError } from '@/core/exceptions/protocol_error';

const MODE_01_RESPONSE = 0x41;
const BLOCK_SIZE = 0x20;
const LAST_SUPPORT_PID = 0xc0;

/**
 * Scans supported OBD-II Mode 01 PIDs over IDeviceConnector.send directly
 * (raw Mode 01, NOT UDS 0x22). For each support-PID block `base`, the
 * response `41 <base> b0 b1 b2 b3` encodes support for PIDs base+1..base+0x20
 * (MSB of b0 = base+1). The bit for base+0x20 is the "more supported" flag
 * for the next block.
 */
export class ObdPidScanner implements IObdPidScanner {
  constructor(private readonly connector: IDeviceConnector) {}

  async scanSupportedPids(signal?: AbortSignal): Promise<number[]> {
    const result: number[] = [];
    let base = 0x00;
    for (;;) {
      if (signal?.aborted) break;
      const resp = await this.connector.send(Buffer.from([0x01, base]));
      this.assertMode01(resp, base);
      this.collectSupportedPids(resp, base, result);
      const continuationPid = base + BLOCK_SIZE;
      if (!result.includes(continuationPid)) break;
      if (base >= LAST_SUPPORT_PID) break;
      base = continuationPid;
    }
    return result;
  }

  private assertMode01(resp: Buffer, base: number): void {
    if (resp.length < 6 || resp[0] !== MODE_01_RESPONSE || resp[1] !== base) {
      throw new ProtocolError(`Unexpected Mode 01 response for PID ${base}`);
    }
  }

  private collectSupportedPids(resp: Buffer, base: number, result: number[]): void {
    // Manual bytes: on Hermes the response may arrive as a Uint8Array without readUInt32BE (on-device discovery used to fail).
    const data32 = ((resp[2] << 24) | (resp[3] << 16) | (resp[4] << 8) | resp[5]) >>> 0;
    for (let k = 0; k < 32; k++) {
      if (((data32 >> (31 - k)) & 1) === 1) {
        result.push(base + 1 + k);
      }
    }
  }
}
