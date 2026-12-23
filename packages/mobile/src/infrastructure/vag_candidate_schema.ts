import { z } from 'zod';
import { displayRangeSchema } from '@/infrastructure/sensor_catalog_schema';

/** SPEC 0085: the state rules of the candidate formulas, enforced when the bundled file is loaded. */

/** Reads that must agree with a known signal before a formula is confirmed. */
const MIN_EVIDENCE_PAIRS = 3;

const decodeSchema = z
  .object({
    type: z.literal('BYTES_LINEAR'),
    bytes: z.union([z.literal(1), z.literal(2), z.literal(4)]),
    mul: z.number(),
    div: z.number().positive(),
    offset: z.number(),
    signed: z.literal(true).optional()
  })
  .strict();

const base = {
  code: z.string().regex(/^[0-9A-F]{4}$/),
  ecu: z.string().regex(/^[0-9A-F]{3}$/).refine((e) => e !== '7E0', { message: 'omit ecu for the engine (7E0)' }).optional(),
  bytes: z.number().int().min(1).nullable(),
  formulas: z.number().int().min(1),
  nameEn: z.string().min(1),
  formula: z.string().min(1),
  reason: z.string().min(10)
} as const;

const readable = {
  ...base,
  name: z.string().min(1),
  unit: z.string(),
  decode: decodeSchema,
  min: z.number(),
  max: z.number(),
  choice: z.string().min(1)
} as const;

const evidenceSchema = z
  .object({
    ref: z.string().regex(/^(PID:[0-9A-F]{2}|DID:[0-9A-F]{4}(@[0-9A-F]{3})?)$/),
    factor: z.number().positive().optional(),
    tolerance: z.number().positive(),
    driftPerS: z.number().positive().optional(),
    maxGapS: z.number().positive(),
    pairs: z.number().int().min(MIN_EVIDENCE_PAIRS)
  })
  .strict();

const sensorSchema = z
  .object({
    summary: z.string().min(20).max(240),
    typical: z.string().min(5),
    category: z.string().min(1),
    vizKind: z.enum(['gauge', 'value']),
    decimals: z.number().int().min(0),
    min: z.number(),
    max: z.number(),
    display: displayRangeSchema.optional()
  })
  .strict();

const candidateSchema = z
  .discriminatedUnion('state', [
    z.object({ state: z.literal('confirmed'), ...readable, unit: z.string().min(1), evidence: evidenceSchema, sensor: sensorSchema }).strict(),
    z.object({ state: z.literal('probable'), ...readable }).strict(),
    z.object({ state: z.literal('rejected'), ...base }).strict()
  ])
  .refine((e) => e.state === 'rejected' || e.bytes === e.decode.bytes || (e.state === 'probable' && e.bytes === null), {
    message: 'the answer must have exactly the bytes of the formula'
  });

export const vagCandidateCatalogSchema = z
  .object({
    /** CC BY-SA 4.0: source and licence travel with the data. */
    attribution: z.string().regex(/github\.com\/OBDb.*CC BY-SA 4\.0/),
    packSha256: z.string().regex(/^[0-9a-f]{64}$/),
    entries: z
      .array(candidateSchema)
      .min(1)
      .refine((all) => new Set(all.map((e) => `${e.code}@${e.ecu ?? ''}`)).size === all.length, { message: 'duplicate (code, ecu)' })
  })
  .strict();
