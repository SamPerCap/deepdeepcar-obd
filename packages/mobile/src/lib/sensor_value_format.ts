import type { SensorDefinition } from '@/core/value_objects/sensor_definition';

/**
 * SPEC 0068 RF2: text of a reading for the kinds that are not a dial or a chart. Pure.
 * - state: label of the raw integer («N», «3ª», «Gasolina»); unknown → «Código N»; no table → «Valor N».
 * - bits: one row per labelled flag («Sí/No»); no table → the raw bits grouped by nibble.
 * - value: number with Spanish grouping («48.213 km»).
 * The bit view takes a table and a number, so per-bit signals (SPEC 0066) can reuse it.
 */

export type FormatSpec = Pick<SensorDefinition, 'vizKind' | 'unit' | 'decimals' | 'states' | 'bits' | 'decode'>;

export interface BitRow {
  readonly bit: number;
  readonly label: string;
  readonly on: boolean;
}

/** Raw integer behind a decoded reading of an unscaled code. */
function rawInt(value: number): number {
  return Math.max(0, Math.round(value));
}

/** Bit `n` of a non-negative integer up to 2^32-1 (no 32-bit signed operators). */
function bitOf(value: number, n: number): boolean {
  return Math.floor(rawInt(value) / 2 ** n) % 2 === 1;
}

export function stateLabel(spec: Pick<SensorDefinition, 'states'>, value: number): string {
  const raw = rawInt(value);
  if (!spec.states) return `Valor ${raw}`;
  return spec.states.labels[String(raw)] ?? `Código ${raw}`;
}

/** Labelled flags, most significant first as listed in the catalog; null without a table. */
export function bitRows(spec: Pick<SensorDefinition, 'bits'>, value: number): BitRow[] | null {
  if (!spec.bits) return null;
  return spec.bits.flags.map((f) => ({ bit: f.bit, label: f.label, on: bitOf(value, f.bit) }));
}

/** '0000 0110' for one byte; `bytes` = how many the code carries. */
export function rawBits(value: number, bytes: number): string {
  const width = Math.max(1, bytes) * 8;
  const bin = rawInt(value).toString(2).padStart(width, '0').slice(-width);
  return bin.replace(/(.{4})(?=.)/g, '$1 ');
}

/** Bytes a code carries (BYTES_LINEAR knows; the 1-byte LINEAR/BITFIELD formulas carry one). */
export function decodeBytes(spec: Pick<SensorDefinition, 'decode'>): number {
  return spec.decode.type === 'BYTES_LINEAR' ? spec.decode.bytes : 1;
}

/** Spanish number: '.' every three digits, ',' for decimals. */
export function groupThousands(value: number, decimals: number): string {
  const fixed = Math.abs(value).toFixed(decimals);
  const [int, frac] = fixed.split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const sign = value < 0 && Number(fixed) !== 0 ? '-' : '';
  return `${sign}${grouped}${frac ? `,${frac}` : ''}`;
}

/** Most active flags named in one line; above it the text gives the count. */
export const BITS_TEXT_MAX = 2;

/** One-line text of a reading, for lists and the detail hero. */
export function readingText(spec: FormatSpec, value: number): string {
  const unit = spec.unit ? ` ${spec.unit}` : '';
  switch (spec.vizKind) {
    case 'state':
      return stateLabel(spec, value);
    case 'bits': {
      const rows = bitRows(spec, value);
      if (!rows) return rawBits(value, decodeBytes(spec));
      const on = rows.filter((r) => r.on).map((r) => r.label);
      if (on.length === 0) return 'Ninguno';
      // Long tables (PID 41) would wrap a list row: the count; the flag rows carry the detail.
      return on.length <= BITS_TEXT_MAX ? on.join(', ') : `${on.length} de ${rows.length} activos`;
    }
    case 'value':
      return `${groupThousands(value, spec.decimals)}${unit}`;
    default:
      return `${value.toFixed(spec.decimals)}${unit}`;
  }
}
