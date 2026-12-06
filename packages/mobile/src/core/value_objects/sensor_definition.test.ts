import { catalogKey, definitionKey, parseSensorKey } from './sensor_definition';

/** SPEC 0062 RF1: catalog keys carry the unit; engine keys unchanged. */
describe('catalogKey / parseSensorKey', () => {
  it.each([
    ['DID', '11BD', undefined, 'DID:11BD'],
    ['DID', '11BD', '7E0', 'DID:11BD'],
    ['DID', '11BD', '7e0', 'DID:11BD'],
    ['PID', '0C', undefined, 'PID:0C'],
    ['DID', '2203', '714', 'DID:2203@714'],
    ['DID', '0030', '7E1', 'DID:0030@7E1']
  ] as const)('%s %s on %s → %s', (kind, code, ecu, key) => {
    expect(catalogKey(kind, code, ecu)).toBe(key);
  });

  it('parses back what catalogKey builds (engine without ecu)', () => {
    expect(parseSensorKey('DID:2203@714')).toEqual({ kind: 'DID', code: '2203', ecu: '714' });
    expect(parseSensorKey('DID:11BD')).toEqual({ kind: 'DID', code: '11BD' });
    expect(parseSensorKey('DID:11BD@7E0')).toEqual({ kind: 'DID', code: '11BD' });
    expect(parseSensorKey('IDE00193')).toBeNull();
    expect(parseSensorKey('DID:2203@71')).toBeNull();
  });

  it('definitionKey uses the entry\'s own unit', () => {
    expect(definitionKey({ kind: 'DID', code: '2203', ecu: '714' })).toBe('DID:2203@714');
    expect(definitionKey({ kind: 'DID', code: '11BD' })).toBe('DID:11BD');
  });
});
