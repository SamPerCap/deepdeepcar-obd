import { ecuName, responseIdFor, PHYSICAL_ECU_ADDRESSES, VAG_UNITS, isGatewayUnit, isEngineFamily, DIAGNOSTIC_ECU_ADDRESSES } from '@/core/constants/ecu_names';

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

describe('VAG gateway-routed units (SPEC 0061 AC1)', () => {
  // Oracle: research note 2026-12-05 §1.1 (ODIS extract, openpilot #1238, OBDb hdr/rax).
  const TABLE: ReadonlyArray<readonly [string, string, string, string]> = [
    ['19', '710', '77A', 'Pasarela'],
    ['17', '714', '77E', 'Cuadro de instrumentos'],
    ['08', '746', '7B0', 'Climatización'],
    ['03', '713', '77D', 'ABS/ESP'],
    ['15', '715', '77F', 'Airbag'],
    ['44', '712', '77C', 'Dirección asistida'],
    ['09', '70E', '778', 'Electrónica central'],
    ['16', '70C', '776', 'Columna de dirección'],
    ['10', '70A', '774', 'Ayuda al aparcamiento'],
    ['5F', '773', '7DD', 'Infotainment'],
    ['65', '70B', '775', 'Presión de neumáticos']
  ];

  it('the table holds exactly the research rows', () => {
    expect(VAG_UNITS.map((u) => [u.word, u.request, u.response, u.name])).toEqual(TABLE);
  });

  it('every response is request + 0x6A (the MQB rule, computed)', () => {
    for (const u of VAG_UNITS) expect(parseInt(u.response, 16)).toBe(parseInt(u.request, 16) + 0x6a);
  });

  it('responseIdFor looks the table up, keeps +8 for 7E0..7E7, else null', () => {
    for (const [, req, resp] of TABLE) {
      expect(responseIdFor(req)).toBe(resp);
      expect(responseIdFor(req.toLowerCase())).toBe(resp);
    }
    expect(responseIdFor('7E0')).toBe('7E8');
    expect(responseIdFor('7E7')).toBe('7EF');
    expect(responseIdFor('711')).toBeNull(); // immobilizer: not in the table
    expect(responseIdFor('77E')).toBeNull(); // a response id is not a request
  });

  it('ecuName accepts the request or the response id of both families', () => {
    for (const [, req, resp, name] of TABLE) {
      expect(ecuName(req)).toBe(name);
      expect(ecuName(resp)).toBe(name);
    }
    expect(ecuName('7E0')).toBe('Motor');
    expect(ecuName('711')).toBe('Centralita 711');
  });

  it('isGatewayUnit only for table requests; isEngineFamily only for 7E0..7E7', () => {
    expect(isGatewayUnit('714')).toBe(true);
    expect(isGatewayUnit('7E1')).toBe(false);
    expect(isGatewayUnit('77E')).toBe(false);
    expect(isEngineFamily('7E1')).toBe(true);
    expect(isEngineFamily('714')).toBe(false);
    expect(isEngineFamily('7DF')).toBe(false);
  });

  it('DIAGNOSTIC_ECU_ADDRESSES = 7E0..7E7 then the table requests', () => {
    expect(DIAGNOSTIC_ECU_ADDRESSES).toEqual([...PHYSICAL_ECU_ADDRESSES, ...TABLE.map((r) => r[1])]);
  });
});
