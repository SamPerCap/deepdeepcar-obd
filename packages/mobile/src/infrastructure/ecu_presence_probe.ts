import type { IDeviceConnector } from '@/core/interfaces/device_connector';
import type { IEcuPresenceProbe } from '@/core/interfaces/ecu_presence_probe';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';
import { UDS_SERVICE } from '@/infrastructure/uds_constants';

const POSITIVE_TESTER_PRESENT = 0x7e;
const NEGATIVE_RESPONSE = 0x7f;

/**
 * SPEC 0057: TesterPresent (3E 00) to the physical address. Any UDS answer —
 * positive (7E 00) or negative (7F 3E xx) — means an ECU lives there; NO DATA,
 * other adapter errors or a timeout mean nobody answered. Link failures propagate.
 */
export class TesterPresentEcuProbe implements IEcuPresenceProbe {
  constructor(private readonly connector: IDeviceConnector) {}

  async isPresent(ecuAddress: string): Promise<boolean> {
    try {
      const resp = await this.connector.send(Buffer.from([UDS_SERVICE.TESTER_PRESENT, 0x00]), ecuAddress);
      return resp.length > 0 && (resp[0] === POSITIVE_TESTER_PRESENT || resp[0] === NEGATIVE_RESPONSE);
    } catch (error) {
      if (error instanceof Elm327Error || error instanceof TimeoutError) return false;
      throw error;
    }
  }
}
