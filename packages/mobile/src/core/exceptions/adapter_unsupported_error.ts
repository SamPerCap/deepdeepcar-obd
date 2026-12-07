import { ProtocolError } from '@/core/exceptions/protocol_error';

/**
 * SPEC 0061: the adapter cannot do what the request needs (no receive filter for a
 * gateway-routed unit, no flow control for a multi-frame answer). Typed so callers skip
 * the unit instead of reading the wrong ECU's data. Not an Elm327Error on purpose: the
 * presence probe must not mistake it for "nobody answered".
 */
export type AdapterLimitation = 'no_filter' | 'no_flow_control';

export class AdapterUnsupportedError extends ProtocolError {
  /** SPEC 0065: what the adapter lacks. `no_filter` = nothing of that unit is readable; `no_flow_control` = only multi-frame answers fail. */
  readonly limitation: AdapterLimitation;

  constructor(message: string, cause?: unknown, limitation: AdapterLimitation = 'no_filter') {
    super(message, cause);
    this.limitation = limitation;
    this.name = 'AdapterUnsupportedError';
    Object.setPrototypeOf(this, AdapterUnsupportedError.prototype);
  }
}
