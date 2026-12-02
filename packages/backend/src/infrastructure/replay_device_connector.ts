import { injectable, unmanaged } from 'inversify';
import { IDeviceConnector } from '@/core/interfaces/device_connector';
import { UDS_SERVICE, UDS_POSITIVE_RESPONSE } from '@/infrastructure/uds_constants';
import {
  defaultReplaySeed,
  didKey,
  type ReplaySensorScript
} from '@/infrastructure/replay_seed';

/** NRC used for an unknown/unseeded DID: Request Out Of Range (CE 561? no — UDS). */
const NRC_REQUEST_OUT_OF_RANGE = 0x31;

/**
 * Scripted IDeviceConnector (SPEC 0010): returns deterministic raw UDS
 * responses so the full HTTP → UDS → ODX pipeline runs end-to-end WITHOUT the
 * physical dongle. Selected via `DEVICE_CONNECTOR=replay`. Pure transport
 * simulation — it knows nothing of ODX or HTTP (SRP); the per-DID data lives in
 * replay_seed. `send()` never throws on an unknown request — it answers with a
 * UDS negative response so the error path is exercised, never crashing.
 */
@injectable()
export class ReplayDeviceConnector implements IDeviceConnector {
  private connected = false;

  // @unmanaged(): plain seed data, not container-managed — Inversify skips it
  // and the default applies (tests can still inject a custom seed directly).
  constructor(@unmanaged() private readonly seed: ReadonlyMap<string, ReplaySensorScript> = defaultReplaySeed()) {}

  async connect(_address: string): Promise<void> {
    this.connected = true;
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  isConnected(): boolean {
    return this.connected;
  }

  async send(request: Buffer): Promise<Buffer> {
    const service = request[0];
    if (service === UDS_SERVICE.DIAGNOSTIC_SESSION_CONTROL) {
      return Buffer.from([UDS_POSITIVE_RESPONSE.DIAGNOSTIC_SESSION_CONTROL, request[1]]);
    }
    if (service === UDS_SERVICE.READ_DATA_BY_IDENTIFIER) {
      return this.readData(request[1], request[2]);
    }
    return this.negative(service ?? 0, NRC_REQUEST_OUT_OF_RANGE);
  }

  /** Builds the `62 hi lo <data>` echo, or a negative response if unseeded. */
  private readData(hi: number, lo: number): Buffer {
    const script = this.seed.get(didKey(hi, lo));
    if (!script) {
      return this.negative(UDS_SERVICE.READ_DATA_BY_IDENTIFIER, NRC_REQUEST_OUT_OF_RANGE);
    }
    if (script.negativeNrc !== undefined) {
      return this.negative(UDS_SERVICE.READ_DATA_BY_IDENTIFIER, script.negativeNrc);
    }
    return Buffer.from([UDS_POSITIVE_RESPONSE.READ_DATA_BY_IDENTIFIER, hi, lo, ...script.data]);
  }

  /** UDS negative response frame: 7F <requestedService> <nrc>. */
  private negative(requestedService: number, nrc: number): Buffer {
    return Buffer.from([UDS_SERVICE.NEGATIVE_RESPONSE, requestedService, nrc]);
  }
}
