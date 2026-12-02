import { ProtocolError } from '@/core/exceptions/protocol_error';

/**
 * Adapter/protocol fault from an ELM327-class device: error tokens
 * (NO DATA, CAN ERROR, ...) or unparseable ASCII-hex responses.
 * Extends ProtocolError (HTTP 502) — distinct from ConnectionError (503)
 * which covers link faults (send-before-connect, pipe link loss).
 */
export class Elm327Error extends ProtocolError {
  constructor(message: string, cause?: unknown) {
    super(message, cause);
    this.name = 'Elm327Error';
    Object.setPrototypeOf(this, Elm327Error.prototype);
  }
}
