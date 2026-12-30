import { loadObdbCatalog, toOdxFormula } from './sensor_catalog_loader';
import { formulaStrategies } from './odx_formula_strategies';

/**
 * Wheel speeds (DID 1800-1803 via ECU 713) and battery current (DID 2A09 via ECU 710), decoded with the
 * shipped catalog entries. Payloads are copied from a real trip (ddc-trip-29, Seat Ibiza 6F): the
 * trip stores answers longer than 6 bytes as uppercase hex, so each wheel payload is 12 bytes.
 *
 * Evidence (trip only, not a bench oracle):
 * - Wheel payload = six big-endian 16-bit words. Word 0 moves with time, is 0 at standstill and is
 *   almost identical across the four wheels sampled together, so it is the wheel speed.
 *   Scale /10 (0.1 km/h) is an assumption: the trip cannot confirm it because its series timestamps are
 *   per-sample latencies, not a shared clock. Max word 0 in the trip is 501 (50.1 km/h at /10).
 *   Words 1 to 5 are not confirmed; they are not decoded here.
 * - Battery current: the trip records 4-byte unsigned integers in amperes * 1000 (3843 to 13400).
 *   All positive in this trip; `signed: true` is kept because the sign is only read from the raw word.
 */
const WHEEL_TRIP_PAYLOADS: ReadonlyArray<readonly [did: string, hex: string, leadingWordKmh: number]> = [
  ['1800', '008C02000000FFFEFFFEFFFE', 14],
  ['1800', '018C02000000046404A1047B', 39.6],
  ['1800', '00FD02000000046404A1047B', 25.3],
  ['1801', '00000200000004A104F604C7', 0],
  ['1801', '01370200000004A104F604C7', 31.1],
  ['1802', '000004000701046704C70494', 0],
  ['1802', '013504000701046704C70494', 30.9],
  ['1803', '00000400070104BF052104EA', 0],
  ['1803', '01340400070104BF052104EA', 30.8]
];

function formulaFor(code: string, ecu: string) {
  const def = loadObdbCatalog().find((d) => d.code === code && d.ecu === ecu);
  if (!def) throw new Error(`no obdb catalog entry for DID ${code} @ ${ecu}`);
  const formula = toOdxFormula(def);
  if (formula.type !== 'BYTES_LINEAR') throw new Error(`DID ${code} is not BYTES_LINEAR`);
  return formula;
}

describe('wheel speed DIDs 1800-1803 @ 713 (trip-29 payloads)', () => {
  it.each(['1800', '1801', '1802', '1803'])('DID %s reads only the leading 16-bit word, /10 km/h', (code) => {
    const formula = formulaFor(code, '713');
    expect(formula.bytes).toBe(2);
    expect(formula.signed).toBeUndefined();
  });

  it.each(WHEEL_TRIP_PAYLOADS)('DID %s payload %s decodes to %p km/h', (code, hex, kmh) => {
    const value = formulaStrategies.BYTES_LINEAR(formulaFor(code, '713'), Buffer.from(hex, 'hex'));
    expect(value).toBeCloseTo(kmh, 6);
  });

  it('never produces the absurd magnitudes of the whole 12-byte answer read as one integer', () => {
    // Reproduces the bad value: the whole payload as one big-endian integer, /10, is ~1e27.
    const hex = '008C02000000FFFEFFFEFFFE';
    const wholeAsInteger = parseInt(hex, 16) / 10;
    expect(wholeAsInteger).toBeGreaterThan(1e17);
    const value = formulaStrategies.BYTES_LINEAR(formulaFor('1800', '713'), Buffer.from(hex, 'hex'));
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(300);
  });
});

describe('battery current DID 2A09 @ 710 (signed, A x 1000)', () => {
  it('is declared signed and reads 4 bytes', () => {
    const formula = formulaFor('2A09', '710');
    expect(formula.bytes).toBe(4);
    expect(formula.signed).toBe(true);
  });

  it.each([
    ['7036 raw from the trip', '00001B7C', 7.036],
    ['13400 raw from the trip (max seen)', '00003458', 13.4],
    ['negative: -6204 as two\'s complement', 'FFFFE7C4', -6.204]
  ])('%s', (_name, hex, amps) => {
    const value = formulaStrategies.BYTES_LINEAR(formulaFor('2A09', '710'), Buffer.from(hex, 'hex'));
    expect(value).toBeCloseTo(amps, 6);
  });
});
