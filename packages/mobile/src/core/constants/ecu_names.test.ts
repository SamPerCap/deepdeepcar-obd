import { ecuName, responseIdFor, PHYSICAL_ECU_ADDRESSES } from '@/core/constants/ecu_names';

describe('ecuName', () => {
  it('names the engine and gearbox by request or response id', () => {
    expect(['7E0', '7E8', '7e0', '7E1', '7E9'].map(ecuName)).toEqual(['Motor', 'Motor', 'Motor', 'Cambio', 'Cambio']);
  });
  it('keeps the given address for the rest', () => {
    expect(ecuName('7E2')).toBe('Centralita 7E2');
    expect(ecuName('7EA')).toBe('Centralita 7EA');
    expect(ecuName('18DAF110')).toBe('Centralita 18DAF110');
  });
});

describe('responseIdFor', () => {
  it('request + 8 for 7E0..7E7, null otherwise', () => {
    expect(PHYSICAL_ECU_ADDRESSES.map(responseIdFor)).toEqual(['7E8', '7E9', '7EA', '7EB', '7EC', '7ED', '7EE', '7EF']);
    expect(responseIdFor('7DF')).toBeNull();
    expect(responseIdFor('7E8')).toBeNull();
    expect(responseIdFor('xyz')).toBeNull();
  });
});
