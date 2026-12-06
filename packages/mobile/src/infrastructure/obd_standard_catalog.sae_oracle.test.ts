import { loadStandardCatalog, toOdxFormula } from './sensor_catalog_loader';
import { formulaStrategies } from './odx_formula_strategies';

/**
 * SAE J1979 oracle for every Mode 01 PID of the bundled catalog.
 * Each reference is the formula as the standard writes it (A, B = first data bytes),
 * written independently of the catalog's mul/div/offset encoding, and evaluated on
 * the same sample bytes (§14: expected values are computed, never hand-typed).
 * Replaces the per-PID tests of SPECs 0041-0043, which had enshrined wrong decodes.
 */

type Ref = { unit: string; f: (a: number, b: number) => number };

const word = (a: number, b: number): number => 256 * a + b;
const pct = (a: number): number => (100 / 255) * a;
const trim = (a: number): number => (100 / 128) * a - 100;
const temp = (a: number): number => a - 40;
const raw = (a: number): number => a;
const lambda = (a: number, b: number): number => (2 / 65536) * word(a, b);
const int16 = (a: number, b: number): number => {
  const w = word(a, b);
  return w >= 0x8000 ? w - 0x10000 : w;
};

const SAE: Readonly<Record<string, Ref>> = {
  '04': { unit: '%', f: pct },
  '05': { unit: '°C', f: temp },
  '06': { unit: '%', f: trim },
  '07': { unit: '%', f: trim },
  '08': { unit: '%', f: trim },
  '09': { unit: '%', f: trim },
  '0A': { unit: 'kPa', f: (a) => 3 * a },
  '0B': { unit: 'kPa', f: raw },
  '0C': { unit: 'rpm', f: (a, b) => word(a, b) / 4 },
  '0D': { unit: 'km/h', f: raw },
  '0E': { unit: '°', f: (a) => a / 2 - 64 },
  '0F': { unit: '°C', f: temp },
  '10': { unit: 'g/s', f: (a, b) => word(a, b) / 100 },
  '11': { unit: '%', f: pct },
  '12': { unit: 'flag', f: raw },
  '13': { unit: 'flag', f: raw },
  ...Object.fromEntries(['14', '15', '16', '17', '18', '19', '1A', '1B'].map((c) => [c, { unit: 'mV', f: (a: number) => (a / 200) * 1000 }])),
  '1C': { unit: 'flag', f: raw },
  '1D': { unit: 'flag', f: raw },
  '1E': { unit: 'flag', f: raw },
  '1F': { unit: 's', f: word },
  '21': { unit: 'km', f: word },
  '22': { unit: 'kPa', f: (a, b) => 0.079 * word(a, b) },
  '23': { unit: 'kPa', f: (a, b) => 10 * word(a, b) },
  ...Object.fromEntries(['24', '25', '26', '27', '28', '29', '2A', '2B'].map((c) => [c, { unit: 'λ', f: lambda }])),
  '2C': { unit: '%', f: pct },
  '2D': { unit: '%', f: trim },
  '2E': { unit: '%', f: pct },
  '2F': { unit: '%', f: pct },
  '30': { unit: 'veces', f: raw },
  '31': { unit: 'km', f: word },
  '32': { unit: 'Pa', f: (a, b) => int16(a, b) / 4 },
  '33': { unit: 'kPa', f: raw },
  '3C': { unit: '°C', f: (a, b) => word(a, b) / 10 - 40 },
  '3D': { unit: '°C', f: (a, b) => word(a, b) / 10 - 40 },
  '3E': { unit: '°C', f: (a, b) => word(a, b) / 10 - 40 },
  '3F': { unit: '°C', f: (a, b) => word(a, b) / 10 - 40 },
  '41': { unit: 'flag', f: raw },
  '42': { unit: 'V', f: (a, b) => word(a, b) / 1000 },
  '43': { unit: '%', f: (a, b) => (100 / 255) * word(a, b) },
  '44': { unit: 'λ', f: lambda },
  '45': { unit: '%', f: pct },
  '46': { unit: '°C', f: temp },
  '47': { unit: '%', f: pct },
  '48': { unit: '%', f: pct },
  '49': { unit: '%', f: pct },
  '4A': { unit: '%', f: pct },
  '4C': { unit: '%', f: pct },
  '4D': { unit: 'min', f: word },
  '4E': { unit: 'min', f: word },
  // SPEC 0068: byte A = maximum equivalence ratio (unscaled), not a bit field; B-D are SPEC 0066's.
  '4F': { unit: 'λ', f: raw },
  '50': { unit: 'g/s', f: (a) => 10 * a },
  '51': { unit: 'enum', f: raw },
  '55': { unit: '%', f: trim },
  '56': { unit: '%', f: trim },
  '57': { unit: '%', f: trim },
  '58': { unit: '%', f: trim },
  '5C': { unit: '°C', f: temp },
  '5E': { unit: 'L/h', f: (a, b) => word(a, b) / 20 }
};

/** Bitmap/status PIDs whose whole response is shown raw: only byte A is checked. */
const SAMPLES: readonly (readonly number[])[] = [
  [0x00, 0x00, 0x00, 0x00],
  [0x01, 0x02, 0x00, 0x00],
  [0x7f, 0xff, 0x00, 0x00],
  [0x80, 0x00, 0x00, 0x00],
  [0xa5, 0x3c, 0x00, 0x00],
  [0xff, 0xff, 0x00, 0x00]
];

const catalog = loadStandardCatalog();

/** Category per PID: it drives the Live filter chips, so a typo would add a stray chip. */
const CATEGORIES: Readonly<Record<string, readonly string[]>> = {
  Motor: ['04', '05', '0C', '0E', '43', '5C'],
  Combustible: ['06', '07', '08', '09', '0A', '22', '23', '2F', '44', '51', '5E'],
  Admisión: ['0B', '0F', '10', '11', '45', '47', '48', '49', '4A', '4C'],
  Vehículo: ['0D', '1F', '21'],
  Ambiente: ['33', '46'],
  Eléctrico: ['42'],
  'Sensores O2': ['13', '14', '15', '16', '17', '18', '19', '1A', '1B', '1D', '24', '25', '26', '27', '28', '29', '2A', '2B', '55', '56', '57', '58'],
  'Monitoreo OBD': ['1C', '30', '31', '41', '4D', '4E', '4F', '50'],
  Emisiones: ['12', '2C', '2D', '2E', '32'],
  Catalizador: ['3C', '3D', '3E', '3F'],
  Auxiliares: ['1E']
};

describe('Mode 01 catalog vs SAE J1979 oracle', () => {
  it('covers exactly the catalog PIDs (no entry without an oracle, no oracle without an entry)', () => {
    expect(catalog.map((d) => d.code).sort()).toEqual(Object.keys(SAE).sort());
  });

  it('does not list supported-PID bitmaps (00, 20, 40, 60...) as sensors', () => {
    expect(catalog.filter((d) => parseInt(d.code, 16) % 0x20 === 0)).toEqual([]);
  });

  it('assigns every PID its expected category', () => {
    const actual: Record<string, string[]> = {};
    for (const d of catalog) (actual[d.category] ??= []).push(d.code);
    for (const codes of Object.values(actual)) codes.sort();
    expect(actual).toEqual(CATEGORIES);
  });

  describe.each(catalog.map((d) => [d.code, d] as const))('PID %s', (code, def) => {
    const ref = SAE[code];

    it('has the SAE unit', () => {
      expect(def.unit).toBe(ref.unit);
    });

    it.each(SAMPLES.map((s) => [s.map((b) => b.toString(16).padStart(2, '0')).join(' '), s] as const))('decodes %s like the standard', (_label, sample) => {
      const formula = toOdxFormula(def);
      if (formula.type !== 'BYTES_LINEAR') throw new Error(`PID ${code} is not BYTES_LINEAR`);
      const value = formulaStrategies.BYTES_LINEAR(formula, Buffer.from(sample));
      // Raw multi-byte bitmaps (41) read all their bytes; the oracle compares the leading byte only.
      const expected = ref.f === raw && formula.bytes > 1 ? null : ref.f(sample[0], sample[1]);
      if (expected === null) {
        expect(Math.floor(value / 256 ** (formula.bytes - 1))).toBe(sample[0]);
      } else {
        expect(value).toBeCloseTo(expected, 3);
      }
    });

    it('declares a range that contains every decodable value', () => {
      const formula = toOdxFormula(def);
      // An enum (51 fuel type) only defines some byte values; anything else is "not a valid reading".
      if (formula.type !== 'BYTES_LINEAR' || def.unit === 'enum') return;
      for (const sample of SAMPLES) {
        const value = formulaStrategies.BYTES_LINEAR(formula, Buffer.from(sample));
        expect(value).toBeGreaterThanOrEqual(formula.normalRange.min - 1e-9);
        expect(value).toBeLessThanOrEqual(formula.normalRange.max + 1e-9);
      }
    });
  });
});
