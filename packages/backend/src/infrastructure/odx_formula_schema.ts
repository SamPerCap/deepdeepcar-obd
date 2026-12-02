import { z } from 'zod';

/**
 * Zod schemas for the ODX formula catalog (odx_formulas.json). Validating
 * at load time (rather than trusting the JSON shape) turns a malformed
 * catalog entry into a fail-fast InvalidFormulaConfigError instead of a
 * silent NaN/undefined surfacing at translation time.
 */

const normalRangeSchema = z
  .object({
    min: z.number(),
    max: z.number()
  })
  .refine((range) => range.min <= range.max, {
    message: 'normalRange.min must be <= normalRange.max'
  });

const linearFormulaSchema = z.object({
  name: z.string().min(1),
  type: z.literal('LINEAR'),
  scale: z.number(),
  offset: z.number(),
  unit: z.string().min(1),
  normalRange: normalRangeSchema
});

// No normalRange: a bitfield is inherently constrained to [0, 1].
const bitfieldFormulaSchema = z.object({
  name: z.string().min(1),
  type: z.literal('BITFIELD'),
  bitPosition: z.number().int().min(0).max(7),
  unit: z.string().min(1)
});

const lookupFormulaSchema = z.object({
  name: z.string().min(1),
  type: z.literal('LOOKUP'),
  table: z.record(z.string().regex(/^0x[0-9A-Fa-f]{2}$/), z.number()),
  unit: z.string().min(1),
  normalRange: normalRangeSchema
});

export const odxFormulaSchema = z.discriminatedUnion('type', [
  linearFormulaSchema,
  bitfieldFormulaSchema,
  lookupFormulaSchema
]);

export const odxFormulaFileSchema = z.record(z.string().regex(/^IDE[0-9A-Fa-f]+$/), odxFormulaSchema);

export type LinearFormula = z.infer<typeof linearFormulaSchema>;
export type BitfieldFormula = z.infer<typeof bitfieldFormulaSchema>;
export type LookupFormula = z.infer<typeof lookupFormulaSchema>;
export type ODXFormula = z.infer<typeof odxFormulaSchema>;
export type ODXFormulaType = ODXFormula['type'];
