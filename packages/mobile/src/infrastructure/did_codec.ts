import { DidCodec } from '@/core/interfaces/did_codec';
import { UnknownDidError } from '@/core/exceptions/uds_error';

/** Default DID→2-byte map, sourced from SPEC 0003 requests/mocks (D2). */
export function defaultDidMap(): ReadonlyMap<string, Buffer> {
  return new Map<string, Buffer>([
    ['IDE00193', Buffer.from([0x00, 0x93])],
    ['IDE00201', Buffer.from([0x00, 0x01])],
    ['IDE00202', Buffer.from([0x00, 0x02])]
  ]);
}

/**
 * Config-driven DID codec. The string→bytes mapping is not derivable
 * arithmetically from the DID hexCode (see design D2), so it is supplied
 * as an injectable map (OCP: add a DID = add a map entry).
 */
export class MapDidCodec implements DidCodec {
  constructor(private readonly map: ReadonlyMap<string, Buffer>) {}

  encode(did: string): Buffer {
    const bytes = this.map.get(did.toUpperCase());
    if (!bytes) {
      throw new UnknownDidError(did);
    }
    return Buffer.from(bytes); // defensive copy
  }
}
