/**
 * SPEC 0026 (§4.3, CA2/CA3 base) — odx_formula_loader.ts adapted to a static
 * `import` of odx_formulas.json (no `fs`; Metro packages the JSON at build
 * time). Verifies the loader still validates via the Zod schema and yields
 * the 3 production DIDs, mirroring the scope backend's equivalent test
 * covers for the disk-reading version (packages/backend/tests/unit/
 * odx_formula_loader.test.ts) but without the filePath-fixture cases, which
 * don't apply once the source is a static import.
 */
import { loadOdxFormulas } from './odx_formula_loader';

describe('loadOdxFormulas (SPEC 0026 — static import)', () => {
  it('loads the 3 production DIDs (IDE00193, IDE00201, IDE00202)', () => {
    const formulas = loadOdxFormulas();

    expect(formulas.size).toBe(3);
    expect(formulas.has('IDE00193')).toBe(true);
    expect(formulas.has('IDE00201')).toBe(true);
    expect(formulas.has('IDE00202')).toBe(true);
  });

  it('returns a ReadonlyMap-like object exposing get/has', () => {
    const formulas = loadOdxFormulas();

    expect(typeof formulas.get).toBe('function');
    expect(typeof formulas.has).toBe('function');
  });

  it('IDE00193 is a LINEAR formula with scale 0.5', () => {
    const formula = loadOdxFormulas().get('IDE00193');

    expect(formula?.type).toBe('LINEAR');
    expect((formula as { scale: number }).scale).toBe(0.5);
  });

  it('IDE00201 is a LINEAR formula with scale 1', () => {
    const formula = loadOdxFormulas().get('IDE00201');

    expect(formula?.type).toBe('LINEAR');
    expect((formula as { scale: number }).scale).toBe(1);
  });

  it('IDE00202 is a BITFIELD formula', () => {
    const formula = loadOdxFormulas().get('IDE00202');

    expect(formula?.type).toBe('BITFIELD');
  });
});
