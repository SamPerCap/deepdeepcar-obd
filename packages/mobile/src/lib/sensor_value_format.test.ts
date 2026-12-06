import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import { bitRows, groupThousands, rawBits, readingText, stateLabel } from '@/lib/sensor_value_format';

const def = (ref: string): SensorDefinition => {
  const d = catalogIndex().get(ref);
  if (!d) throw new Error(`missing ${ref}`);
  return d;
};

describe('stateLabel (SPEC 0068 RF2)', () => {
  it('gear: 0 = N, 1..7 = ordinal, 255 = no data', () => {
    const gear = def('DID:14CB');
    expect(stateLabel(gear, 0)).toBe('N');
    expect(stateLabel(gear, 3)).toBe('3ª');
    expect(stateLabel(gear, 255)).toBe('—');
  });
  it('unknown raw value of a table → «Código N»', () => {
    expect(stateLabel(def('DID:14CB'), 9)).toBe('Código 9');
  });
  it('no table → «Valor N»', () => {
    expect(stateLabel(def('DID:482B@746'), 2)).toBe('Valor 2');
  });
  it('fuel type and OBD standard follow SAE J1979', () => {
    expect(stateLabel(def('PID:51'), 1)).toBe('Gasolina');
    expect(stateLabel(def('PID:1C'), 6)).toBe('EOBD (Europa)');
  });
});

describe('rawBits', () => {
  it('one byte, grouped by nibble', () => {
    expect(rawBits(6, 1)).toBe('0000 0110');
  });
  it('four bytes keep the high bit', () => {
    expect(rawBits(0x80000001, 4)).toBe('1000 0000 0000 0000 0000 0000 0000 0001');
  });
});

describe('bitRows', () => {
  it('PID 13 = 0x03 → bank 1 sensors 1 and 2 present', () => {
    const rows = bitRows(def('PID:13'), 0x03);
    expect(rows).not.toBeNull();
    const on = (rows ?? []).filter((r) => r.on).map((r) => r.bit);
    expect(on).toEqual([0, 1]);
    expect((rows ?? []).length).toBe(8);
  });
  it('PID 41 reads bits of the high bytes (byte B bit 0 = bit 16)', () => {
    const rows = bitRows(def('PID:41'), 2 ** 16) ?? [];
    expect(rows.find((r) => r.bit === 16)?.on).toBe(true);
    expect(rows.filter((r) => r.on)).toHaveLength(1);
  });
  it('no table → null (the caller shows the raw bits)', () => {
    expect(bitRows(def('PID:0C'), 3)).toBeNull();
  });
});

describe('groupThousands', () => {
  it('Spanish grouping and decimal comma', () => {
    expect(groupThousands(48213, 0)).toBe('48.213');
    expect(groupThousands(1234.56, 1)).toBe('1.234,6');
    expect(groupThousands(999, 0)).toBe('999');
    expect(groupThousands(-1234567, 0)).toBe('-1.234.567');
  });
});

describe('readingText', () => {
  it('value: grouped with unit', () => {
    expect(readingText(def('DID:2203@714'), 48213)).toBe('48.213 km');
  });
  it('state: the label alone', () => {
    expect(readingText(def('DID:14CB'), 2)).toBe('2ª');
  });
  it('bits with a table: the active flags, or «Ninguno»', () => {
    expect(readingText(def('PID:13'), 0x01)).toBe('Banco 1, sonda 1');
    expect(readingText(def('PID:13'), 0)).toBe('Ninguno');
  });
  it('bits with more than two active flags: the count', () => {
    expect(readingText(def('PID:13'), 0x07)).toBe('3 de 8 activos');
  });
  it('gauge/line: fixed decimals with unit', () => {
    expect(readingText(def('PID:0D'), 87)).toBe('87 km/h');
  });
});
