import { MapDidCodec, defaultDidMap } from '@/infrastructure/did_codec';
import { UnknownDidError } from '@/core/exceptions/uds_error';

describe('MapDidCodec (design D2/D3)', () => {
  it('encode("IDE00193") -> Buffer.from([0x00, 0x93]) (source of truth: SPEC mocks, not hexCode arithmetic)', () => {
    const codec = new MapDidCodec(defaultDidMap());

    expect(codec.encode('IDE00193').equals(Buffer.from([0x00, 0x93]))).toBe(true);
  });

  it('encode("IDE00201") -> Buffer.from([0x00, 0x01])', () => {
    const codec = new MapDidCodec(defaultDidMap());

    expect(codec.encode('IDE00201').equals(Buffer.from([0x00, 0x01]))).toBe(true);
  });

  it('is case-insensitive on the DID key', () => {
    const codec = new MapDidCodec(defaultDidMap());

    expect(codec.encode('ide00193').equals(Buffer.from([0x00, 0x93]))).toBe(true);
  });

  it('throws UnknownDidError for a DID with no mapping', () => {
    const codec = new MapDidCodec(defaultDidMap());

    expect(() => codec.encode('IDE99999')).toThrow(UnknownDidError);
  });

  it('returns a defensive copy (mutating the returned buffer does not affect subsequent calls)', () => {
    const codec = new MapDidCodec(defaultDidMap());

    const first = codec.encode('IDE00193');
    first[0] = 0xff;
    const second = codec.encode('IDE00193');

    expect(second.equals(Buffer.from([0x00, 0x93]))).toBe(true);
  });

  it('accepts a custom map injected via constructor (OCP: new DIDs without touching UDSHandler)', () => {
    const customMap = new Map<string, Buffer>([['IDE12345', Buffer.from([0xab, 0xcd])]]);
    const codec = new MapDidCodec(customMap);

    expect(codec.encode('IDE12345').equals(Buffer.from([0xab, 0xcd]))).toBe(true);
    expect(() => codec.encode('IDE00193')).toThrow(UnknownDidError);
  });
});
