import type { IdentificationPorts } from '@/application/services/unit_identification';
import { ENGINE_ECU_ADDRESS, responseIdFor } from '@/core/constants/ecu_names';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';
import type { EcuMessage } from '@/infrastructure/ble/elm327_codec';

/** The connector methods identification needs (the runner passes mutex-wrapped ones). */
export interface IdentificationTransport {
  send(data: Buffer, target?: string): Promise<Buffer>;
  sendAllEcu(data: Buffer, target?: string): Promise<EcuMessage[]>;
}

const ENGINE_RESPONSE_ID = responseIdFor(ENGINE_ECU_ADDRESS);

/**
 * SPEC 0061 RF5: adapts the ELM327 connector to `IdentificationPorts`. UDS 22 goes to the
 * unit's physical address; mode 09 is broadcast and only the engine's answer is kept
 * (or the only answer when the adapter gives no headers).
 */
export function connectorIdentificationPorts(transport: IdentificationTransport): IdentificationPorts {
  return {
    readDid: (ecu, did) => transport.send(Buffer.from([0x22, did >> 8, did & 0xff]), ecu),
    readMode09: async (infoType) => {
      const messages = await transport.sendAllEcu(Buffer.from([0x09, infoType]));
      const engine = messages.find((m) => m.ecu === ENGINE_RESPONSE_ID) ?? (messages.every((m) => m.ecu === null) ? messages[0] : undefined);
      if (!engine) throw new Elm327Error('ELM327: NO DATA (no mode 09 answer from the engine)');
      return engine.data;
    }
  };
}
