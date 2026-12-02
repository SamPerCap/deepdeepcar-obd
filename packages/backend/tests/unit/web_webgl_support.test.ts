import { isWebGLAvailable } from '../../public/js/webgl_support.js';

const fakeDoc = (getContextImpl: (t: string) => any) =>
  ({
    createElement: () => ({ getContext: getContextImpl }),
  } as unknown as Document);

describe('isWebGLAvailable (SPEC 0016, CA1)', () => {
  it('returns false when getContext yields null', () => {
    expect(isWebGLAvailable(fakeDoc(() => null))).toBe(false);
  });

  it('returns true when getContext yields a context object', () => {
    expect(isWebGLAvailable(fakeDoc(() => ({})))).toBe(true);
  });

  it('falls back to experimental-webgl when webgl is null', () => {
    const seen: string[] = [];
    const doc = fakeDoc((type: string) => {
      seen.push(type);
      if (type === 'webgl') return null;
      if (type === 'experimental-webgl') return {};
      return null;
    });

    expect(isWebGLAvailable(doc)).toBe(true);
    expect(seen).toEqual(['webgl', 'experimental-webgl']);
  });

  it('never throws when getContext throws', () => {
    const doc = fakeDoc(() => {
      throw new Error('no gl');
    });

    expect(() => isWebGLAvailable(doc)).not.toThrow();
    expect(isWebGLAvailable(doc)).toBe(false);
  });

  it('never throws when createElement throws', () => {
    const doc = {
      createElement: () => {
        throw new Error('x');
      },
    } as unknown as Document;

    expect(() => isWebGLAvailable(doc)).not.toThrow();
    expect(isWebGLAvailable(doc)).toBe(false);
  });

  it('defaults to global document when no doc passed', () => {
    expect(() => isWebGLAvailable()).not.toThrow();
    expect(typeof isWebGLAvailable()).toBe('boolean');
  });
});
