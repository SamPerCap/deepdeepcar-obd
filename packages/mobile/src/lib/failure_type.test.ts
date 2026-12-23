import { failureTypeText, udsFailureTypeText } from './failure_type';
import { dtcDetailText, SINGLE_SOURCE_NOTE } from './dtc_detail';
import { isVagVin } from './vin_brand';

describe('UDS failure type (SPEC 0086 RF5)', () => {
  it('every byte decodes: nothing for 00, Spanish text otherwise', () => {
    expect(failureTypeText(0)).toBeNull();
    for (let byte = 1; byte <= 0xff; byte++) expect(failureTypeText(byte)).toEqual(expect.any(String));
  });

  it.each([
    [0x11, 'cortocircuito a masa'],
    [0x13, 'circuito abierto'],
    [0x2d, 'fallo de señal'],
    [0x4f, 'fallo interno de la centralita'],
    [0x9f, 'fallo de un componente'],
    [0xa0, 'tipo de fallo A0'],
    [0xef, 'tipo de fallo EF'],
    [0xf0, 'específico del fabricante'],
    [0xff, 'específico del fabricante']
  ])('0x%s', (byte, text) => expect(failureTypeText(byte)).toBe(text));

  it('reads the suffix of a full UDS code', () => {
    expect(udsFailureTypeText('P0301-11')).toBe('cortocircuito a masa');
    expect(udsFailureTypeText('B1234-00')).toBeNull();
    expect(udsFailureTypeText(undefined)).toBeNull();
  });
});

describe('fault row detail', () => {
  it('adds the failure type and the single-source note', () => {
    expect(dtcDetailText({ description: 'Avería.', udsCode: 'P0301-12', singleSource: true })).toBe(
      `Avería. Tipo de fallo: cortocircuito a positivo. ${SINGLE_SOURCE_NOTE}`
    );
    expect(dtcDetailText({ description: 'Avería.' })).toBe('Avería.');
  });
});

describe('Volkswagen group VIN', () => {
  it.each([
    ['VSSZZZ6FZJR000001', true],
    ['wvwzzzawzey000001', true],
    ['VF1XXXXXXXX000001', false],
    [null, false]
  ])('%s', (vin, expected) => expect(isVagVin(vin)).toBe(expected));
});
