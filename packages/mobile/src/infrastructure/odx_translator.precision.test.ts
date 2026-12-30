/** Readings keep the decimals their catalog entry declares (0.1 at least). */
import { ODXTranslator } from './odx_translator';
import { catalogIndex, toOdxFormula } from './sensor_catalog_loader';

const read = (key: string, hex: string): number => {
  const def = catalogIndex().get(key);
  if (!def) throw new Error(`${key} is not in the catalog`);
  return new ODXTranslator(new Map([[key, toOdxFormula(def)]])).parse(key, Buffer.from(hex, 'hex')).value;
};

const word = (n: number): string => n.toString(16).padStart(4, '0');

it.each(['24', '25', '26', '27', '28', '29', '2A', '2B', '44'])('PID %s tells lambda 0.95 from 0.9', (pid) => {
  const [rich, richer] = [0.95, 0.9].map((l) => read(`PID:${pid}`, word(Math.round((l * 65536) / 2))));
  expect([rich, richer]).toEqual([0.95, 0.9]);
});

it('fuel trims keep their two decimals', () => {
  expect(read('PID:06', '81')).toBe(0.78); // 129 * 100 / 128 - 100 = 0.78125
});

it('entries with fewer decimals still round to 0.1', () => {
  expect(read('PID:04', '80')).toBe(50.2); // 128 * 100 / 255 = 50.196
});
