import { SensorValueRange } from '@/core/value_objects/sensor_reading';

/**
 * Structural (duck-typed) shape of a parsed sensor value. `SensorValue`
 * satisfies this shape via its public getters. Using a structural
 * interface here (rather than the `SensorValue` class type directly)
 * keeps `ISensorParser` implementable by any object exposing these
 * readonly fields, without forcing callers through `SensorValue.create()`
 * (useful for adapters/tests that just need to hand back a literal).
 */
export interface SensorValueLike {
  readonly value: number;
  readonly unit: string;
  readonly range: SensorValueRange;
}

/**
 * Abstraction over raw-byte-to-value translation for a given sensor
 * (e.g. ODX formulas: IDE00193 bytes -> pressure in bar).
 */
export interface ISensorParser {
  parse(did: string, rawBytes: Buffer): SensorValueLike;
}
