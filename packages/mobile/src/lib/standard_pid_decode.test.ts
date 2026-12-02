import { Buffer } from 'buffer';
import { ODXTranslator } from '@/infrastructure/odx_translator';
import type { ODXFormula } from '@/infrastructure/odx_formula_schema';
import { loadStandardCatalog, toOdxFormula } from '@/infrastructure/sensor_catalog_loader';
import { loadOdxFormulas } from '@/infrastructure/odx_formula_loader';

interface DecodeCase {
  readonly code: string;
  readonly bytes: readonly number[];
  readonly expected: number;
}

/** Oráculos verificados programáticamente (contrato §5 — scratchpad/verify_0032_oracles.js). */
const CASES: readonly DecodeCase[] = [
  { code: '04', bytes: [0xff], expected: 100 },
  { code: '04', bytes: [0x33], expected: 20 },
  { code: '04', bytes: [0x00], expected: 0 },
  { code: '05', bytes: [0x87], expected: 95 },
  { code: '05', bytes: [0x00], expected: -40 },
  { code: '0A', bytes: [0x64], expected: 300 },
  { code: '0A', bytes: [0x00], expected: 0 },
  { code: '0B', bytes: [0x65], expected: 101 },
  { code: '0C', bytes: [0x1a, 0xf8], expected: 1726 },
  { code: '0C', bytes: [0x00, 0x00], expected: 0 },
  { code: '0C', bytes: [0xff, 0xfe], expected: 16383.5 },
  { code: '0D', bytes: [0x78], expected: 120 },
  { code: '0D', bytes: [0x00], expected: 0 },
  { code: '0E', bytes: [0x80], expected: 0 },
  { code: '0E', bytes: [0x9b], expected: 13.5 },
  { code: '0F', bytes: [0x46], expected: 30 },
  { code: '10', bytes: [0x01, 0xf4], expected: 5 },
  { code: '10', bytes: [0x0b, 0xb8], expected: 30 },
  { code: '11', bytes: [0xcc], expected: 80 },
  { code: '11', bytes: [0xff], expected: 100 },
  { code: '1F', bytes: [0x00, 0x3c], expected: 60 },
  { code: '1F', bytes: [0x0e, 0x10], expected: 3600 },
  { code: '21', bytes: [0x01, 0x2c], expected: 300 },
  { code: '2F', bytes: [0x66], expected: 40 },
  { code: '2F', bytes: [0xff], expected: 100 },
  { code: '33', bytes: [0x63], expected: 99 },
  { code: '42', bytes: [0x36, 0xb0], expected: 14 },
  { code: '42', bytes: [0x2e, 0xe0], expected: 12 },
  { code: '46', bytes: [0x51], expected: 41 },
  { code: '5C', bytes: [0x8c], expected: 100 },
  { code: '5E', bytes: [0x00, 0xc8], expected: 10 },
  { code: '5E', bytes: [0x01, 0x2c], expected: 15 }
];

describe('decodificación del catálogo estándar (CA4, data-driven)', () => {
  const translator = new ODXTranslator(
    new Map(loadStandardCatalog().map((def): [string, ODXFormula] => [def.code, toOdxFormula(def)]))
  );

  // El catálogo crece por SPEC (0040-0043, con tests propios); aquí basta con que
  // cada caso de la tabla siga existiendo en él (§45).
  it('todos los PIDs de la tabla existen en el catálogo', () => {
    const catalog = new Set(loadStandardCatalog().map((d) => d.code));
    expect(CASES.map((c) => c.code).filter((c) => !catalog.has(c))).toEqual([]);
  });

  for (const c of CASES) {
    it(`PID ${c.code}: [${c.bytes.map((b) => '0x' + b.toString(16)).join(', ')}] → ${c.expected}`, () => {
      expect(translator.parse(c.code, Buffer.from([...c.bytes])).value).toBe(c.expected);
    });
  }
});

describe('cadena VAG derivada (loadOdxFormulas equivale al antiguo odx_formulas.json)', () => {
  const translator = new ODXTranslator(loadOdxFormulas());

  it('IDE00193: 0x14 → 10 bar y 0x1A → 13 bar', () => {
    expect(translator.parse('IDE00193', Buffer.from([0x14])).value).toBe(10);
    expect(translator.parse('IDE00193', Buffer.from([0x1a])).value).toBe(13);
  });

  it('IDE00201: 0x96 → 150 mA', () => {
    expect(translator.parse('IDE00201', Buffer.from([0x96])).value).toBe(150);
  });

  it('IDE00202: bit 0 → 1 con 0x01 y 0 con 0x02', () => {
    expect(translator.parse('IDE00202', Buffer.from([0x01])).value).toBe(1);
    expect(translator.parse('IDE00202', Buffer.from([0x02])).value).toBe(0);
  });
});
