import { z } from 'zod';
import { LOCAL_VEHICLE_ID } from '@/config/vehicle';
import type { SensorCorrection } from '@/core/value_objects/sensor_correction';
import { logZodError } from '@/lib/logger';
import sensorCorrectionsJson from '@/infrastructure/sensor_corrections.json';

/**
 * SPEC 0079 — bundled per-vehicle corrections, validated once. An invalid file logs the zod error
 * and yields no corrections: a bad entry must never break reading.
 */
const entrySchema = z
  .object({
    vehicleId: z.string().min(1),
    ref: z.string().regex(/^(PID|DID):[0-9A-F]{2,4}(@[0-9A-F]{3})?$/),
    mul: z.number().finite().refine((n) => n !== 0, 'mul must not be 0'),
    add: z.number().finite(),
    min: z.number().finite().optional(),
    max: z.number().finite().optional(),
    reason: z.string().min(1),
    evidence: z.string().min(1)
  })
  .strict()
  .refine((e) => e.min === undefined || e.max === undefined || e.min < e.max, 'min must be below max');

export const sensorCorrectionsSchema = z
  .object({ corrections: z.array(entrySchema) })
  .strict()
  .refine(
    (f) => new Set(f.corrections.map((c) => `${c.vehicleId}|${c.ref}`)).size === f.corrections.length,
    'duplicate vehicleId + ref'
  );

/** Parses a corrections file; invalid → [] plus one zod log. */
export function parseSensorCorrections(input: unknown): readonly SensorCorrection[] {
  const result = sensorCorrectionsSchema.safeParse(input);
  if (!result.success) {
    logZodError('sensor_corrections', result.error, { source: 'sensor_corrections.json' });
    return [];
  }
  return result.data.corrections;
}

let cache: ReadonlyMap<string, SensorCorrection> | null = null;

function index(): ReadonlyMap<string, SensorCorrection> {
  if (!cache) cache = new Map(parseSensorCorrections(sensorCorrectionsJson).map((c) => [`${c.vehicleId}|${c.ref}`, c]));
  return cache;
}

/** The correction of `ref` for the vehicle, or null. */
export function correctionFor(ref: string, vehicleId: string = LOCAL_VEHICLE_ID): SensorCorrection | null {
  return index().get(`${vehicleId}|${ref}`) ?? null;
}
