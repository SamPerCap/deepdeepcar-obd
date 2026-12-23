import { catalogIndex, loadObdbCatalog, loadStandardCatalog, loadVagCatalog, toOdxFormula } from './sensor_catalog_loader';
import { obdbDidCatalogSchema, OBDB_ATTRIBUTION } from './sensor_catalog_schema';
import { confirmedCandidates } from './vag_candidate_loader';
import { ODXTranslator } from './odx_translator';
import { formulaStrategies } from './odx_formula_strategies';
import obdbDidCatalogJson from './obdb_did_catalog.json';

/**
 * SPEC 0059 AC3: every OBDb engine DID decodes OBDb's own 2023 Seat Ibiza test responses to OBDb's
 * expected values. Responses and expected values are copied verbatim from
 * github.com/OBDb/Seat-Ibiza tests/test_cases/2023/commands/7E0.7E8.22<DID>.yaml (CC BY-SA 4.0),
 * so the oracle is OBDb's decoder, not a hand computation (§14).
 */
const OBDB_2023_CASES: ReadonlyArray<readonly [did: string, response: string, expected: number]> = [
  ['24FC', '7E8056224FC0064', 10],
  ['24FC', '7E8056224FC0122', 29],
  ['24FC', '7E8056224FC0190', 40],
  ['14B4', '7E8056214B403E8', 10],
  ['14B4', '7E8056214B40708', 18],
  ['14B4', '7E8056214B40FA0', 40],
  ['102A', '7E80562102A0DC8', 705.6],
  ['102A', '7E80562102A4A67', 3809.4],
  ['102B', '7E80562102B06D7', 350.2],
  ['102B', '7E80562102B21F4', 1738.4],
  ['11BD', '7E8056211BD0B5F', 18],
  ['11BD', '7E8056211BD0E00', 85.3],
  ['11BD', '7E8056211BD0E02', 85.5],
  ['11F0', '7E8056211F02E46', 92.54688],
  ['11F0', '7E8056211F02F00', 94],
  ['11F0', '7E8056211F05C61', 184.75781],
  ['14CB', '7E8046214CB00', 0],
  ['14CB', '7E8046214CB03', 3],
  ['14CB', '7E8046214CBFF', 255],
  ['10E0', '7E8076210E000003D8B', 15755],
  ['10E0', '7E8076210E000004147', 16711],
  ['1010', '7E8056210100000', 0],
  ['1010', '7E80562101000F3', 24.3],
  ['1010', '7E805621010059F', 143.9],
  ['1097', '7E805621097002A', 395.8374],
  ['1097', '7E805621097004F', 744.5513]
];

/** '7E8 LL 62 DIDH DIDL data…' (single CAN frame, OBDb test format) → data bytes after the echoed DID. */
function payloadOf(did: string, response: string): Buffer {
  const header = response.slice(0, 3);
  const length = parseInt(response.slice(3, 5), 16);
  const body = response.slice(5);
  expect(header).toBe('7E8');
  expect(body.length).toBe(length * 2);
  expect(body.slice(0, 6)).toBe(`62${did}`);
  return Buffer.from(body.slice(6), 'hex');
}

/** The 10 engine DIDs of SPEC 0059 (SPEC 0062 entries are checked in obdb_unit_did_catalog.test.ts). */
const SPEC_0059_DIDS = ['24FC', '14B4', '102A', '102B', '11BD', '11F0', '14CB', '10E0', '1010', '1097'];

describe('OBDb engine DID catalog (SPEC 0059 RF4)', () => {
  const catalog = loadObdbCatalog().filter((d) => SPEC_0059_DIDS.includes(d.code) && d.ecu === undefined);
  const translator = new ODXTranslator(new Map(catalog.map((def) => [def.code, toOdxFormula(def)])));

  it('loads the 10 engine DIDs of the SPEC, all DID / source obdb / without odxId, with an OBDb id', () => {
    expect(catalog.map((d) => d.code)).toEqual(SPEC_0059_DIDS);
    expect(loadObdbCatalog().slice(0, 10)).toEqual(catalog);
    for (const def of catalog) {
      expect(def.kind).toBe('DID');
      expect(def.source).toBe('obdb');
      expect(def.odxId).toBeUndefined();
      expect(def.obdbId).toMatch(/^IBIZA_/);
    }
  });

  it('carries the CC BY-SA attribution, and the schema rejects the file without it', () => {
    expect(obdbDidCatalogJson.attribution).toBe(OBDB_ATTRIBUTION);
    expect(OBDB_ATTRIBUTION).toBe('Data: OBDb (github.com/OBDb/Seat-Ibiza), CC BY-SA 4.0');
    const { attribution: _dropped, ...withoutAttribution } = obdbDidCatalogJson;
    expect(obdbDidCatalogSchema.safeParse(withoutAttribution).success).toBe(false);
  });

  it('every test case targets a catalog DID and every DID has at least one case', () => {
    const covered = new Set(OBDB_2023_CASES.map(([did]) => did));
    expect([...covered].sort()).toEqual(catalog.map((d) => d.code).sort());
  });

  it.each(OBDB_2023_CASES)('22 %s: %s decodes to %d like OBDb', (did, response, expected) => {
    const def = catalog.find((d) => d.code === did);
    const formula = def && toOdxFormula(def);
    if (formula?.type !== 'BYTES_LINEAR') throw new Error(`DID ${did} is not BYTES_LINEAR`);
    const data = payloadOf(did, response);
    expect(formulaStrategies.BYTES_LINEAR(formula, data)).toBeCloseTo(expected, 3);
    // What readCode returns: the same value through the translator (rounded to 0.1).
    expect(translator.parse(did, data).value).toBeCloseTo(expected, 1);
  });

  it('only oil temperature carries thresholds (same limits as PID 5C)', () => {
    const withThresholds = catalog.filter((d) => d.thresholds);
    expect(withThresholds.map((d) => d.code)).toEqual(['11BD']);
    const pid5c = loadStandardCatalog().find((d) => d.code === '5C');
    expect(withThresholds[0].thresholds).toMatchObject({ warnHigh: 130, dangerHigh: 140 });
    expect(pid5c?.thresholds).toMatchObject({ warnHigh: 130, dangerHigh: 140 });
  });

  it('codes are unique across the bundled catalogs', () => {
    const all = [...loadStandardCatalog(), ...loadVagCatalog(), ...loadObdbCatalog(), ...confirmedCandidates()];
    expect(catalogIndex().size).toBe(all.length);
    expect(catalogIndex().get('DID:24FC')?.name).toBe('Combustible en el depósito');
  });
});
