/** Translates a DID string (e.g. 'IDE00193') into its 2-byte UDS identifier. */
export interface DidCodec {
  encode(did: string): Buffer;
}
