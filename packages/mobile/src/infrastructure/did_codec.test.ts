/**
 * SPEC 0026 (§4.1, CA2) — did_codec.ts defaultDidMap() completeness. Mobile
 * had no dedicated test for this file (copied verbatim by SPEC 0024); this
 * SPEC completes the map with IDE00202, closing the gap the SPEC verified in
 * real code ("`defaultDidMap()` solo mapea 2 de los 3 DIDs").
 *
 * IDE00202's 2 bytes have no hardware source of truth yet (contract §4.1,
 * unilateral decision `[0x00, 0x02]` for continuity with IDE00201's
 * `[0x00, 0x01]`) — this test uses that same documented value as its oracle.
 */
import { defaultDidMap, MapDidCodec } from './did_codec';
import { UnknownDidError } from '@/core/exceptions/uds_error';

describe('defaultDidMap (SPEC 0026 CA2)', () => {
  it('resolves all 3 catalog DIDs without throwing', () => {
    const codec = new MapDidCodec(defaultDidMap());

    expect(() => codec.encode('IDE00193')).not.toThrow();
    expect(() => codec.encode('IDE00201')).not.toThrow();
    expect(() => codec.encode('IDE00202')).not.toThrow();
  });

  it('maps IDE00193 to [0x00, 0x93]', () => {
    expect(Array.from(defaultDidMap().get('IDE00193')!)).toEqual([0x00, 0x93]);
  });

  it('maps IDE00201 to [0x00, 0x01]', () => {
    expect(Array.from(defaultDidMap().get('IDE00201')!)).toEqual([0x00, 0x01]);
  });

  it('maps IDE00202 to [0x00, 0x02] (contract §4.1: no hardware source of truth yet)', () => {
    expect(Array.from(defaultDidMap().get('IDE00202')!)).toEqual([0x00, 0x02]);
  });

  it('still throws UnknownDidError for a DID outside the catalog', () => {
    const codec = new MapDidCodec(defaultDidMap());
    expect(() => codec.encode('IDE99999')).toThrow(UnknownDidError);
  });
});
