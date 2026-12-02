import { ProtocolError } from '@/core/exceptions/protocol_error';
import { nrcMessage } from '@/core/constants/uds_nrc';

/** Base for all UDS-specific protocol failures. Default HTTP 502 (upstream). */
export class UDSError extends ProtocolError {
  readonly statusCode: number = 502;
  constructor(message: string, cause?: unknown) {
    super(message, cause);
    this.name = 'UDSError';
    Object.setPrototypeOf(this, UDSError.prototype);
  }
}

/** 7F <sid> <nrc>. message = human-readable NRC (CA4: "Request Out Of Range"). */
export class UDSNegativeResponseError extends UDSError {
  readonly requestedServiceId: number;
  readonly errorCode: number;
  constructor(requestedServiceId: number, errorCode: number) {
    super(nrcMessage(errorCode));
    this.requestedServiceId = requestedServiceId;
    this.errorCode = errorCode;
    this.name = 'UDSNegativeResponseError';
    Object.setPrototypeOf(this, UDSNegativeResponseError.prototype);
  }
}

/** Positive-response service id / echo not what was expected. */
export class UnexpectedResponseError extends UDSError {
  constructor(message: string) {
    super(message);
    this.name = 'UnexpectedResponseError';
    Object.setPrototypeOf(this, UnexpectedResponseError.prototype);
  }
}

/** BR2: a command was attempted with no open session. HTTP 409. */
export class SessionNotOpenError extends UDSError {
  readonly statusCode = 409;
  constructor() {
    super('No UDS session is open. Call openSession() before reading data.');
    this.name = 'SessionNotOpenError';
    Object.setPrototypeOf(this, SessionNotOpenError.prototype);
  }
}

/** DID has valid format but no byte mapping registered in the codec. HTTP 404. */
export class UnknownDidError extends UDSError {
  readonly statusCode = 404;
  constructor(did: string) {
    super(`No UDS byte mapping registered for DID "${did}".`);
    this.name = 'UnknownDidError';
    Object.setPrototypeOf(this, UnknownDidError.prototype);
  }
}
