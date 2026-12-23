import { catalogIndex, engineCatalogDids, loadObdbCatalog, loadVagCatalog, toOdxFormula, unitCatalogDids } from './sensor_catalog_loader';
import { confirmedCandidates } from './vag_candidate_loader';
import { obdbDidCatalogSchema, UNCONFIRMED_NOTE } from './sensor_catalog_schema';
import { ODXTranslator } from './odx_translator';
import { formulaStrategies } from './odx_formula_strategies';
import obdbDidCatalogJson from './obdb_did_catalog.json';
import { definitionKey, type SensorDefinition } from '@/core/value_objects/sensor_definition';
import { responseIdFor } from '@/core/constants/ecu_names';

/**
 * SPEC 0062 AC1/AC2 — non-engine OBDb DIDs (cluster 714, gateway 710, HVAC 746, ABS 713, airbag 715)
 * and the new engine DIDs (11BA, 15A4, 113F).
 *
 * Two independent oracles (§14), neither a hand computation:
 * 1. CAPTURES: OBDb's own test responses with OBDb's expected values, copied verbatim from
 *    github.com/OBDb/Seat-Ibiza tests/test_cases/<year>/commands/<hdr>.<rax>.22<DID>.yaml (CC BY-SA 4.0).
 * 2. FMT: OBDb's signal definitions (`fmt` of signalsets/v3/default.json) evaluated by an OBDb-style
 *    decoder written here, on programmatically built raw values — covers the entries without a capture.
 */

type Case = readonly [ecu: string, did: string, year: number, response: string, expected: number];

const CAPTURES: readonly Case[] = [
  ['714', '2203', 2023, '77E06622203003C8D', 15501],
  ['714', '2203', 2023, '77E06622203004100', 16640],
  ['714', '2203', 2025, '77E06622203003DFF', 15871],
  ['714', '202F', 2023, '77E0462202F48', 14],
  ['714', '202F', 2023, '77E0462202F9B', 97],
  ['714', '1014', 2023, '77E0462101477', 9.5],
  ['714', '1014', 2023, '77E046210149A', 27],
  ['714', '224B', 2023, '77E0562224B0011', 17],
  ['714', '2206', 2009, '77E046222062A', 42],
  ['714', '2206', 2013, '77E046222061A', 26],
  ['714', '2294', 2009, '77E0562229400FF', 255],
  ['714', '2294', 2009, '77E056222940300', 768],
  ['714', '229A', 2009, '77E0562229A00FD', 31.625],
  ['714', '229A', 2009, '77E0562229A0100', 32],
  ['710', '2A0A', 2023, '77A04622A0A37', 15],
  ['710', '2A0A', 2023, '77A04622A0A5B', 51],
  ['710', '2A07', 2023, '77A05622A072296', 12.854],
  ['710', '2A07', 2023, '77A05622A0729C4', 14.692],
  ['710', '2A09', 2023, '77A07622A090000019D', 0.413],
  ['710', '2A09', 2023, '77A07622A09FFFFAC4D', -21.427],
  ['710', '2A0C', 2023, '77A04622A0C3F', 63],
  ['710', '2A10', 2023, '77A04622A1021', 12.3],
  ['746', '2609', 2023, '7B0046226097C', 12],
  ['746', '2609', 2023, '7B00462260990', 22],
  ['746', '2613', 2023, '7B005622613013C', 31.6],
  ['746', '2613', 2023, '7B0056226130155', 34.1],
  ['746', '2605', 2023, '7B0046226051D', 5.8],
  ['746', '2605', 2023, '7B00462260524', 7.2],
  ['746', '2603', 2023, '7B0046226032A', 4200],
  // SPEC 0084: OBDb's formula reads only the first byte (0.666); ours is raw16 / 10 - 40 = 590 / 10 - 40.
  ['746', '2612', 2023, '7B005622612024E', 19],
  ['713', '1800', 2023, '77D100F621800002506\n77D21000701FFFEFFFE\n77D22FFFEAAAAAAAAAA', 3.7],
  ['713', '1800', 2023, '77D100F621800040006\n77D21FFFF00029602A8\n77D22029FAAAAAAAAAA', 102.4],
  ['713', '1801', 2023, '77D100F62180100BF06\n77D2100070105DF12BD\n77D22091CAAAAAAAAAA', 19.1],
  ['713', '1802', 2023, '77D100F621802032604\n77D21FFFF00054507AD\n77D220659AAAAAAAAAA', 80.6],
  ['713', '1803', 2023, '77D100F621803032A04\n77D21FFFF00050A073C\n77D220601AAAAAAAAAA', 81],
  ['715', '2353', 2023, '77F0462235300', 0],
  ['715', '2354', 2023, '77F0462235400', 0],
  ['715', '2355', 2023, '77F0462235500', 0],
  ['715', '2356', 2023, '77F0462235600', 0],
  ['715', '2357', 2023, '77F0462235700', 0],
  ['7E0', '11BA', 2023, '7E8056211BA34A4', 5.3904],
  ['7E0', '11BA', 2023, '7E8056211BA42A4', 6.824],
  ['7E0', '15A4', 2023, '7E8056215A426A0', 39.552],
  ['7E0', '113F', 2023, '7E80562113F09B1', 24.81],
  ['7E0', '113F', 2023, '7E80562113F00FF', 2.55]
];

/** OBDb `fmt` of each SPEC 0062 signal (signalsets/v3/default.json): len bits, mul, div, add, sign. */
interface ObdbFmt {
  readonly len: number;
  readonly mul?: number;
  readonly div?: number;
  readonly add?: number;
  readonly sign?: boolean;
}
const OBDB_FMT: Readonly<Record<string, ObdbFmt>> = {
  '714:2203': { len: 24 },
  '714:202F': { len: 8, add: -58 },
  '714:1014': { len: 8, div: 2, add: -50 },
  '714:224B': { len: 16 },
  '714:2206': { len: 8 },
  '714:2294': { len: 16 },
  '714:229A': { len: 16, div: 8 },
  '710:2A0A': { len: 8, add: -40 },
  '710:2A07': { len: 16, div: 1000, add: 4 },
  '710:2A09': { len: 32, div: 1000, sign: true },
  '710:2A0C': { len: 8 },
  '710:2A10': { len: 8, div: 10, add: 9 },
  '746:2609': { len: 8, div: 2, add: -50 },
  '746:2613': { len: 16, div: 10, sign: true },
  '746:2605': { len: 8, div: 5 },
  '746:2603': { len: 8, mul: 100 },
  '746:2612': { len: 16, div: 10, add: -40 }, // SPEC 0084: own formula, not OBDb's
  '746:482B': { len: 8 },
  '713:1800': { len: 16, div: 10 },
  '713:1801': { len: 16, div: 10 },
  '713:1802': { len: 16, div: 10 },
  '713:1803': { len: 16, div: 10 },
  '715:2353': { len: 8 },
  '715:2354': { len: 8 },
  '715:2355': { len: 8 },
  '715:2356': { len: 8 },
  '715:2357': { len: 8 },
  '7E0:11BA': { len: 16, div: 2500 },
  '7E0:15A4': { len: 16, div: 250 },
  '7E0:113F': { len: 16, div: 100 }
};

/** OBDb-style decode of the leading `len` bits: unsigned or two's complement, then ·mul /div +add. */
function obdbDecode(fmt: ObdbFmt, data: readonly number[]): number {
  const bytes = fmt.len / 8;
  let raw = 0;
  for (let i = 0; i < bytes; i++) raw = raw * 256 + data[i];
  if (fmt.sign === true && raw >= 2 ** (fmt.len - 1)) raw -= 2 ** fmt.len;
  return (raw * (fmt.mul ?? 1)) / (fmt.div ?? 1) + (fmt.add ?? 0);
}

/**
 * OBDb test response (CAN-ID + ISO-TP, one frame per line) → data bytes after `62 DIDH DIDL`.
 * Single frame: `<id> LL 62 …`; multi-frame: first frame `<id> 1L LL …`, then `<id> 2n …` (padding cut by length).
 */
function payloadOf(ecu: string, did: string, response: string): number[] {
  const lines = response.split('\n');
  const rx = responseIdFor(ecu) as string;
  const frames = lines.map((line) => {
    expect(line.slice(0, 3)).toBe(rx);
    return [...Buffer.from(line.slice(3), 'hex')];
  });
  let body: number[];
  if (frames.length === 1) {
    body = frames[0].slice(1, 1 + frames[0][0]);
  } else {
    const length = ((frames[0][0] & 0x0f) << 8) | frames[0][1];
    body = [...frames[0].slice(2), ...frames.slice(1).flatMap((f) => f.slice(1))].slice(0, length);
  }
  expect(Buffer.from(body.slice(0, 3)).toString('hex').toUpperCase()).toBe(`62${did}`);
  return body.slice(3);
}

const entries = loadObdbCatalog();
function entryOf(ecu: string, did: string): SensorDefinition {
  const def = entries.find((d) => d.code === did && (d.ecu ?? '7E0') === ecu);
  if (!def) throw new Error(`no catalog entry ${did}@${ecu}`);
  return def;
}
function decode(def: SensorDefinition, data: readonly number[]): number {
  const formula = toOdxFormula(def);
  if (formula.type !== 'BYTES_LINEAR') throw new Error(`${def.code} is not BYTES_LINEAR`);
  return formulaStrategies.BYTES_LINEAR(formula, Buffer.from(data));
}

describe('SPEC 0062 RF2 — OBDb DIDs of the gateway units + engine oil level', () => {
  const spec0062 = entries.filter((d) => `${d.ecu ?? '7E0'}:${d.code}` in OBDB_FMT);

  it('has exactly the 30 entries of RF2, each with its OBDb fmt', () => {
    expect(spec0062.map((d) => `${d.ecu ?? '7E0'}:${d.code}`).sort()).toEqual(Object.keys(OBDB_FMT).sort());
    expect(entries).toHaveLength(40);
  });

  it.each(CAPTURES)('AC2 capture %s 22 %s (%i): %s decodes to %d like OBDb', (ecu, did, _year, response, expected) => {
    const def = entryOf(ecu, did);
    const data = payloadOf(ecu, did, response);
    expect(decode(def, data)).toBeCloseTo(expected, 3);
    expect(obdbDecode(OBDB_FMT[`${ecu}:${did}`], data)).toBeCloseTo(expected, 3); // the fmt oracle agrees with OBDb
  });

  it('every entry marked 6F/6J has at least one capture above from that generation; «none» has none', () => {
    for (const def of spec0062) {
      const years = CAPTURES.filter(([ecu, did]) => ecu === (def.ecu ?? '7E0') && did === def.code).map(([, , year]) => year);
      if (def.capture === '6F') expect(years.some((y) => y >= 2018)).toBe(true);
      if (def.capture === '6J') expect(years.length > 0 && years.every((y) => y < 2018)).toBe(true);
      if (def.capture === 'none') expect(years).toEqual([]);
    }
  });

  it('AC2 fmt: every entry decodes programmatically built responses exactly like OBDb fmt', () => {
    for (const def of spec0062) {
      const fmt = OBDB_FMT[`${def.ecu ?? '7E0'}:${def.code}`];
      const bytes = fmt.len / 8;
      // Edge and mid raw values over the whole width, plus a trailing byte (longer payloads are allowed).
      const raws = [0, 1, 2 ** (fmt.len - 1) - 1, 2 ** (fmt.len - 1), 2 ** fmt.len - 1, Math.floor(2 ** fmt.len / 3)];
      for (const raw of raws) {
        const data = [...Array(bytes)].map((_, i) => Math.floor(raw / 256 ** (bytes - 1 - i)) % 256);
        expect(decode(def, [...data, 0xaa])).toBeCloseTo(obdbDecode(fmt, data), 6);
      }
    }
  });

  it('entries without a 6F capture tell the user «Dato sin confirmar en este modelo»; 6F ones do not', () => {
    for (const def of spec0062) {
      expect(def.summary.includes(UNCONFIRMED_NOTE)).toBe(def.capture !== '6F');
    }
    expect(spec0062.filter((d) => d.capture !== '6F').map((d) => d.code).sort()).toEqual(['2206', '2294', '229A', '482B']);
  });

  it('the schema rejects an uncaptured entry whose summary hides it', () => {
    const json = structuredClone(obdbDidCatalogJson) as { entries: Array<{ code: string; summary: string }> };
    const fuel = json.entries.find((e) => e.code === '2206') as { summary: string };
    fuel.summary = fuel.summary.replace(UNCONFIRMED_NOTE, 'Dato de prueba sin aviso');
    expect(obdbDidCatalogSchema.safeParse(json).success).toBe(false);
  });

  it('cluster oil temperature reuses the 11BD limits; no other new entry has thresholds', () => {
    const withThresholds = spec0062.filter((d) => d.thresholds).map(definitionKey);
    expect(withThresholds).toEqual(['DID:202F@714']);
    expect(entryOf('714', '202F').thresholds).toMatchObject({ warnHigh: 130, dangerHigh: 140 });
    expect(entryOf('7E0', '11BD').thresholds).toMatchObject({ warnHigh: 130, dangerHigh: 140 });
  });

  it('202F answering FF (OBDb: null) decodes out of range, not as a valid 197 °C', () => {
    const def = entryOf('714', '202F');
    const translator = new ODXTranslator(new Map([['k', toOdxFormula(def)]]));
    expect(translator.parse('k', Buffer.from([0xff])).isWithinRange()).toBe(false);
  });
});

describe('SPEC 0062 RF1/AC1 — catalog identity is (kind, code, ecu)', () => {
  it('DID:2203@714 is the cluster odometer; DID:2203 (engine) is not in the catalog', () => {
    expect(catalogIndex().get('DID:2203@714')?.name).toBe('Kilometraje (cuadro)');
    expect(catalogIndex().get('DID:2203')).toBeUndefined();
    expect(catalogIndex().get('DID:11BD@714')).toBeUndefined();
  });

  it('existing keys are unchanged', () => {
    expect(catalogIndex().get('DID:11BD')?.name).toBe('Temperatura del aceite');
    expect(catalogIndex().get('DID:0093')?.odxId).toBe('IDE00193');
    expect(catalogIndex().get('PID:0C')?.name).toBe('Régimen del motor');
  });

  it('the same DID on two units is allowed; the same (kind, code, ecu) twice is rejected', () => {
    const json = structuredClone(obdbDidCatalogJson) as { entries: Array<Record<string, unknown>> };
    const cluster = json.entries.find((e) => e.code === '1014') as Record<string, unknown>;
    json.entries.push({ ...cluster, ecu: '746' }); // 1014 on another unit: fine
    expect(obdbDidCatalogSchema.safeParse(json).success).toBe(true);
    json.entries.push({ ...cluster }); // 1014@714 twice
    expect(obdbDidCatalogSchema.safeParse(json).success).toBe(false);
  });

  it('`ecu: "7E0"` is rejected: the engine is written by omitting it (one spelling per key)', () => {
    const json = structuredClone(obdbDidCatalogJson) as { entries: Array<Record<string, unknown>> };
    json.entries[0] = { ...json.entries[0], ecu: '7E0' };
    expect(obdbDidCatalogSchema.safeParse(json).success).toBe(false);
  });
});

describe('SPEC 0062 RF3/RF4 — what discovery probes', () => {
  it('the engine probes its new DIDs and no longer the deprecated A/C DIDs 0093/0001/0002', () => {
    const engine = engineCatalogDids();
    expect(engine).toEqual(expect.arrayContaining([0x11ba, 0x15a4, 0x113f, 0x24fc]));
    for (const did of [0x0093, 0x0001, 0x0002, 0x2203, 0x2a0a]) expect(engine).not.toContain(did);
  });

  it('the deprecated A/C entries stay loadable and point to the HVAC unit', () => {
    const deprecated = loadVagCatalog().filter((d) => d.deprecated !== undefined);
    expect(deprecated.map((d) => d.code)).toEqual(['0093', '0001', '0002']);
    expect(deprecated.every((d) => /746/.test(d.deprecated as string))).toBe(true);
  });

  it('each unit gets exactly its own catalog DIDs', () => {
    const units = unitCatalogDids();
    const expected: Record<string, number[]> = {};
    for (const def of [...entries, ...confirmedCandidates()].filter((d) => d.ecu !== undefined)) (expected[def.ecu as string] ??= []).push(parseInt(def.code, 16));
    expect(units).toEqual(expected);
    expect(Object.keys(units).sort()).toEqual(['710', '713', '714', '715', '746']);
    expect(units['714']).toEqual([0x2203, 0x202f, 0x1014, 0x224b, 0x2206, 0x2294, 0x229a, 0x220c, 0x22b8]);
  });
});
