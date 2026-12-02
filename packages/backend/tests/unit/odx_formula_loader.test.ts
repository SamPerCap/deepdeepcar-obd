import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { loadOdxFormulas } from '@/infrastructure/odx_formula_loader';
import { InvalidFormulaConfigError } from '@/core/exceptions/odx_error';

describe('loadOdxFormulas', () => {
  describe('production catalog (default filePath)', () => {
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
      const formulas = loadOdxFormulas();
      const formula = formulas.get('IDE00193');

      expect(formula).toBeDefined();
      expect(formula?.type).toBe('LINEAR');
      expect((formula as { scale: number }).scale).toBe(0.5);
    });

    it('IDE00202 is a BITFIELD formula', () => {
      const formulas = loadOdxFormulas();
      const formula = formulas.get('IDE00202');

      expect(formula).toBeDefined();
      expect(formula?.type).toBe('BITFIELD');
    });
  });

  describe('invalid configs (custom filePath fixtures)', () => {
    let tmpDir: string;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'odx-formula-loader-test-'));
    });

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    function writeFixture(fileName: string, contents: string): string {
      const filePath = path.join(tmpDir, fileName);
      fs.writeFileSync(filePath, contents, 'utf-8');
      return filePath;
    }

    it('throws InvalidFormulaConfigError for syntactically broken JSON', () => {
      const filePath = writeFixture('broken.json', '{ "IDE00193": { "type": "LINEAR", ');

      expect(() => loadOdxFormulas(filePath)).toThrow(InvalidFormulaConfigError);
    });

    it('throws InvalidFormulaConfigError for an unknown formula type ("CUBIC")', () => {
      const filePath = writeFixture(
        'unknown-type.json',
        JSON.stringify({
          IDEBAD1: {
            name: 'Bad Formula',
            type: 'CUBIC',
            scale: 1,
            offset: 0,
            unit: 'bar',
            normalRange: { min: 0, max: 10 }
          }
        })
      );

      expect(() => loadOdxFormulas(filePath)).toThrow(InvalidFormulaConfigError);
    });

    it('throws InvalidFormulaConfigError when scale is a string instead of a number', () => {
      const filePath = writeFixture(
        'scale-string.json',
        JSON.stringify({
          IDEBAD1: {
            name: 'Bad Formula',
            type: 'LINEAR',
            scale: '0.5',
            offset: 0,
            unit: 'bar',
            normalRange: { min: 0, max: 10 }
          }
        })
      );

      expect(() => loadOdxFormulas(filePath)).toThrow(InvalidFormulaConfigError);
    });

    it('throws InvalidFormulaConfigError when normalRange.min > normalRange.max', () => {
      const filePath = writeFixture(
        'inverted-range.json',
        JSON.stringify({
          IDEBAD1: {
            name: 'Bad Formula',
            type: 'LINEAR',
            scale: 1,
            offset: 0,
            unit: 'bar',
            normalRange: { min: 16, max: 5 }
          }
        })
      );

      expect(() => loadOdxFormulas(filePath)).toThrow(InvalidFormulaConfigError);
    });

    it('throws InvalidFormulaConfigError for a LINEAR formula missing normalRange', () => {
      const filePath = writeFixture(
        'linear-missing-range.json',
        JSON.stringify({
          IDEBAD1: {
            name: 'Bad Formula',
            type: 'LINEAR',
            scale: 1,
            offset: 0,
            unit: 'bar'
          }
        })
      );

      expect(() => loadOdxFormulas(filePath)).toThrow(InvalidFormulaConfigError);
    });

    it('throws InvalidFormulaConfigError for a BITFIELD formula with bitPosition out of 0-7 range', () => {
      const filePath = writeFixture(
        'bitfield-bad-position.json',
        JSON.stringify({
          IDEBAD1: {
            name: 'Bad Formula',
            type: 'BITFIELD',
            bitPosition: 9,
            unit: 'boolean'
          }
        })
      );

      expect(() => loadOdxFormulas(filePath)).toThrow(InvalidFormulaConfigError);
    });

    it('throws InvalidFormulaConfigError when filePath points to a non-existent file', () => {
      const filePath = path.join(tmpDir, 'does-not-exist.json');

      expect(() => loadOdxFormulas(filePath)).toThrow(InvalidFormulaConfigError);
    });

    it('loads a valid custom fixture successfully (sanity check the fixture mechanism itself)', () => {
      const filePath = writeFixture(
        'valid.json',
        JSON.stringify({
          IDE00AB1: {
            name: 'Good Formula',
            type: 'LINEAR',
            scale: 1,
            offset: 0,
            unit: 'bar',
            normalRange: { min: 0, max: 10 }
          }
        })
      );

      const formulas = loadOdxFormulas(filePath);

      expect(formulas.get('IDE00AB1')?.type).toBe('LINEAR');
    });
  });
});
