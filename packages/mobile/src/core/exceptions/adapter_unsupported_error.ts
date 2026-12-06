import { ProtocolError } from '@/core/exceptions/protocol_error';

/**
 * SPEC 0061: the adapter cannot do what the request needs (no receive filter for a
 * gateway-routed unit, no flow control for a multi-frame answer). Typed so callers skip
 * the unit instead of reading the wrong ECU's data. Not an Elm327Error on purpose: the
 * presence probe must not mistake it for "nobody answered".
 */
export class AdapterUnsupportedError extends ProtocolError {
  constructor(message: string, cause?: unknown) {
    super(message, cause);
    this.name = 'AdapterUnsupportedError';
    Object.setPrototypeOf(this, AdapterUnsupportedError.prototype);
  }
}
