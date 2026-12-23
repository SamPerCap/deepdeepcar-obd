import { z } from 'zod';

/**
 * Zod schemas of the bundled identification catalog (SPEC 0032).
 * Same fail-fast criterion as odx_formula_schema.ts: a malformed JSON
 * blows up on load (InvalidFormulaConfigError via the loader), not as a
 * silent NaN at runtime.
 */

const decodeSpecSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('BYTES_LINEAR'),
    bytes: z.number().int().min(1).max(4),
    mul: z.number(),
    div: z.number().refine((d) => d !== 0, { message: 'div must not be 0' }),
    offset: z.number(),
    /** Raw read as two's complement (e.g. PID 32 evap pressure, signed int16). */
    signed: z.boolean().optional()
  }),
  z.object({ type: z.literal('LINEAR'), scale: z.number(), offset: z.number() }),
  z.object({ type: z.literal('BITFIELD'), bitPosition: z.number().int().min(0).max(7) })
]);

/**
 * Warning/danger thresholds (UI step 8 leftovers). `basis` is required: each threshold states where
 * it comes from (criteria in docs/CATALOG_THRESHOLDS.md). `profile: 'voltage'` = takes them from the
 * alternator profile chosen in Settings (P1-5), not from the JSON. Limits ordered dangerLow < warnLow < warnHigh < dangerHigh.
 */
const bandsThresholdsSchema = z
  .object({
    dangerLow: z.number().optional(),
    warnLow: z.number().optional(),
    warnHigh: z.number().optional(),
    dangerHigh: z.number().optional(),
    basis: z.string().min(10)
  })
  .strict()
  .refine((t) => [t.dangerLow, t.warnLow, t.warnHigh, t.dangerHigh].some((x) => x !== undefined), { message: 'thresholds need at least one bound' })
  .refine(
    (t) => {
      const seq = [t.dangerLow, t.warnLow, t.warnHigh, t.dangerHigh].filter((x): x is number => x !== undefined);
      return seq.every((x, i) => i === 0 || seq[i - 1] < x);
    },
    { message: 'thresholds must satisfy dangerLow < warnLow < warnHigh < dangerHigh' }
  );
const profileThresholdsSchema = z.object({ profile: z.literal('voltage'), basis: z.string().min(10) }).strict();
export const catalogThresholdsSchema = z.union([profileThresholdsSchema, bandsThresholdsSchema]);

/** SPEC 0068 RF4: physical scale of a gauge/line, separate from the decode range; `basis` = its source. */
export const displayRangeSchema = z
  .object({ min: z.number(), max: z.number(), basis: z.string().min(10) })
  .strict()
  .refine((r) => r.min < r.max, { message: 'display.min must be below display.max' });

/** SPEC 0068 RF2: labels of an enum by raw integer value ('0' → 'N'); `basis` = the table's source. */
const statesSchema = z
  .object({ basis: z.string().min(10), labels: z.record(z.string().regex(/^\d+$/), z.string().min(1)) })
  .strict();

/** SPEC 0068 RF2: meaning of each bit of a bit field (bit 0 = LSB of the decoded integer). */
const bitsSchema = z
  .object({
    basis: z.string().min(10),
    flags: z.array(z.object({ bit: z.number().int().min(0).max(31), label: z.string().min(1) }).strict()).min(1)
  })
  .strict();

const baseEntryShape = {
  /** Spanish display name (SPEC 0056): what every screen shows. */
  name: z.string().min(1),
  /** SAE / original English name, kept for search. */
  nameEn: z.string().min(1),
  /** Plain Spanish: what it is and why you would care (1-2 sentences). */
  summary: z.string().min(20).max(240),
  /** Hand-written normal value, only where no `thresholds` generate it (lib/sensor_meaning.ts). */
  typical: z.string().min(5).optional(),
  unit: z.string().min(1),
  decode: decodeSpecSchema,
  category: z.string().min(1),
  min: z.number().optional(),
  max: z.number().optional(),
  vizKind: z.enum(['line', 'gauge', 'boolean', 'value', 'state', 'bits']),
  decimals: z.number().int().min(0),
  thresholds: catalogThresholdsSchema.optional(),
  display: displayRangeSchema.optional(),
  states: statesSchema.optional(),
  bits: bitsSchema.optional()
} as const;

type VizShape = {
  vizKind: string;
  min?: number;
  max?: number;
  display?: { min: number; max: number };
  states?: unknown;
  bits?: unknown;
};

/**
 * SPEC 0068: `display` only on gauge/line and inside the decode range (it is a scale, never a wider
 * validity range); `states` only on state; `bits` only on bits.
 */
function coherentViz(e: VizShape): boolean {
  if (e.display) {
    if (e.vizKind !== 'gauge' && e.vizKind !== 'line') return false;
    if (e.min === undefined || e.max === undefined || e.display.min < e.min || e.display.max > e.max) return false;
  }
  if (e.states !== undefined && e.vizKind !== 'state') return false;
  if (e.bits !== undefined && e.vizKind !== 'bits') return false;
  return true;
}
const VIZ_MESSAGE = { message: 'display only on gauge/line inside min..max; states only on state; bits only on bits' };

/** min/max required except BITFIELD (which is bounded to [0,1] by definition). */
function requiresRange(entry: { decode: { type: string }; min?: number; max?: number }): boolean {
  return entry.decode.type === 'BITFIELD' || (entry.min !== undefined && entry.max !== undefined);
}
const RANGE_MESSAGE = { message: 'non-BITFIELD entries require min and max' };

export const obdStandardEntrySchema = z
  .object({
    kind: z.literal('PID'),
    code: z.string().regex(/^[0-9A-F]{2}$/),
    source: z.literal('obd_standard'),
    ...baseEntryShape
  })
  .refine(requiresRange, RANGE_MESSAGE)
  .refine(coherentViz, VIZ_MESSAGE);

export const vagDidEntrySchema = z
  .object({
    kind: z.literal('DID'),
    code: z.string().regex(/^[0-9A-F]{4}$/),
    source: z.literal('vag_curated'),
    odxId: z.string().regex(/^IDE[0-9A-F]+$/),
    /** SPEC 0062 RF3: kept loadable for old pins, never probed; the note says where the value lives. */
    deprecated: z.string().min(10).optional(),
    ...baseEntryShape
  })
  .refine(requiresRange, RANGE_MESSAGE)
  .refine(coherentViz, VIZ_MESSAGE);

/**
 * SPEC 0059: engine-ECU (7E0) DIDs taken from OBDb's Seat-Ibiza signalset (verified on a 2023 Ibiza 6F).
 * No odxId: they are read raw (mode 22) and decoded from `decode`. `obdbId` = OBDb's signal id.
 * SPEC 0062: `ecu` = request id of the gateway-routed unit that owns the DID (omitted = engine 7E0);
 * `capture` = whether OBDb has a test response from a 6F, only from the 6J, or none.
 */
export const obdbDidEntrySchema = z
  .object({
    kind: z.literal('DID'),
    code: z.string().regex(/^[0-9A-F]{4}$/),
    source: z.literal('obdb'),
    obdbId: z.string().regex(/^[A-Z0-9_]+$/),
    ecu: z.string().regex(/^[0-9A-F]{3}$/).refine((e) => e !== '7E0', { message: 'omit ecu for the engine (7E0)' }).optional(),
    capture: z.enum(['6F', '6J', 'none']),
    ...baseEntryShape
  })
  .strict()
  .refine(requiresRange, RANGE_MESSAGE)
  .refine(coherentViz, VIZ_MESSAGE);

/** SPEC 0062 RF1: catalog identity is the triple (kind, code, ecu); ecu omitted = engine. */
function uniqueCodes(entries: ReadonlyArray<{ kind: string; code: string; ecu?: string }>): boolean {
  return new Set(entries.map((e) => `${e.kind}:${e.code}@${e.ecu ?? '7E0'}`)).size === entries.length;
}
const UNIQUE_MESSAGE = { message: 'duplicate (kind, code, ecu) in catalog' };

export const obdStandardCatalogSchema = z.array(obdStandardEntrySchema).min(1).refine(uniqueCodes, UNIQUE_MESSAGE);
export const vagDidCatalogSchema = z.array(vagDidEntrySchema).min(1).refine(uniqueCodes, UNIQUE_MESSAGE);

/** SPEC 0062 RF2: wording every entry without a 6F capture carries in its summary. */
export const UNCONFIRMED_NOTE = 'Dato sin confirmar en este modelo';

/** CC BY-SA 4.0 requires the attribution to travel with the data: the file carries it and the loader checks it. */
export const OBDB_ATTRIBUTION = 'Data: OBDb (github.com/OBDb/Seat-Ibiza), CC BY-SA 4.0';
export const obdbDidCatalogSchema = z
  .object({
    attribution: z.literal(OBDB_ATTRIBUTION),
    entries: z
      .array(obdbDidEntrySchema)
      .min(1)
      .refine(uniqueCodes, UNIQUE_MESSAGE)
      // SPEC 0062 RF2: a formula never checked on a 6F says so to the user.
      .refine((entries) => entries.every((e) => e.capture === '6F' || e.summary.includes(UNCONFIRMED_NOTE)), {
        message: `entries without a 6F capture must say «${UNCONFIRMED_NOTE}» in their summary`
      })
  })
  .strict();
