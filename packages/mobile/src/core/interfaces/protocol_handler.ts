/**
 * Abstraction over a diagnostic session protocol (e.g. UDS/ISO 14229).
 * Implementations manage session lifecycle and data retrieval by
 * Diagnostic Identifier (DID).
 */
export interface IProtocolHandler {
  openSession(sessionType: 'extended' | 'standard'): Promise<void>;
  readDataByIdentifier(did: string): Promise<Buffer>;
  closeSession(): Promise<void>;
}
