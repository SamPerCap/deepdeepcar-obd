import {
  hasObdServiceUuid,
  isLikelyObdAdapter,
  matchesObdName,
  pruneStaleDevices,
  rankScannedDevices,
  type RankableDevice
} from './obd_adapter_ranking';

function dev(address: string, name: string | null, rssi: number, extra: Partial<RankableDevice> = {}): RankableDevice {
  return { id: address, address, name, rssi, ...extra };
}

describe('matchesObdName', () => {
  it('reconoce el nombre del Vgate iCar Pro BLE sin distinguir mayúsculas ni guiones', () => {
    expect(matchesObdName('IOS-Vlink')).toBe(true);
    expect(matchesObdName('ios-vlink')).toBe(true);
    expect(matchesObdName('V-LINK')).toBe(true);
    expect(matchesObdName('OBDII')).toBe(true);
    expect(matchesObdName('Veepeak OBDCheck')).toBe(true);
    expect(matchesObdName('vGate iCar Pro')).toBe(true);
  });

  it('no marca nombres ajenos ni nulos', () => {
    expect(matchesObdName(null)).toBe(false);
    expect(matchesObdName('')).toBe(false);
    expect(matchesObdName('Televisor')).toBe(false);
    expect(matchesObdName('WB619818')).toBe(false);
    expect(matchesObdName('TY')).toBe(false);
  });
});

describe('hasObdServiceUuid', () => {
  it('acepta UUID corto y largo (Bluetooth base) en cualquier caja', () => {
    expect(hasObdServiceUuid(['FFF0'])).toBe(true);
    expect(hasObdServiceUuid(['0000ffe0-0000-1000-8000-00805f9b34fb'])).toBe(true);
    expect(hasObdServiceUuid(['000018F0-0000-1000-8000-00805F9B34FB'])).toBe(true);
  });

  it('rechaza ausencia de UUIDs y UUIDs ajenos', () => {
    expect(hasObdServiceUuid(undefined)).toBe(false);
    expect(hasObdServiceUuid(null)).toBe(false);
    expect(hasObdServiceUuid([])).toBe(false);
    expect(hasObdServiceUuid(['180d', '0000180f-0000-1000-8000-00805f9b34fb'])).toBe(false);
    // un UUID de 128 bits propietario que solo contiene "fff0" no cuenta
    expect(hasObdServiceUuid(['1234fff0-aaaa-bbbb-cccc-ddddeeeeffff'])).toBe(false);
  });
});

describe('isLikelyObdAdapter', () => {
  it('un dispositivo sin nombre que anuncia FFF0 es probable OBD', () => {
    expect(isLikelyObdAdapter(dev('AA', null, -60, { serviceUUIDs: ['fff0'] }))).toBe(true);
  });

  it('un dispositivo sin nombre ni UUIDs no lo es', () => {
    expect(isLikelyObdAdapter(dev('AA', null, -40))).toBe(false);
  });
});

describe('rankScannedDevices', () => {
  // Escaneo tipico (recortado): el adaptador es IOS-Vlink a -31 dBm.
  const scan = [
    dev('7B:30', null, -80),
    dev('38:8C', 'Televisor', -82),
    dev('02:00:00:00:00:01', 'IOS-Vlink', -31),
    dev('C0:84', 'net', -94),
    dev('F2:25', null, -81, { serviceUUIDs: ['FFE0'] })
  ];

  it('separa adaptadores OBD (por nombre o UUID) del resto y oculta el resto por defecto', () => {
    const result = rankScannedDevices(scan, { showAll: false });
    expect(result.adapters.map((e) => e.device.address)).toEqual(['02:00:00:00:00:01', 'F2:25']);
    expect(result.others).toEqual([]);
    expect(result.hiddenCount).toBe(3);
  });

  it('con showAll incluye el resto ordenado por señal', () => {
    const result = rankScannedDevices(scan, { showAll: true });
    expect(result.others.map((e) => e.device.address)).toEqual(['7B:30', '38:8C', 'C0:84']);
    expect(result.hiddenCount).toBe(0);
  });

  it('el último usado va primero aunque tenga peor señal, y marcado', () => {
    const result = rankScannedDevices(
      [dev('A', 'OBDII', -40), dev('B', 'IOS-Vlink', -90)],
      { showAll: false, lastUsedAddress: 'B' }
    );
    expect(result.adapters.map((e) => [e.device.address, e.lastUsed])).toEqual([
      ['B', true],
      ['A', false]
    ]);
  });

  it('el último usado entra en la sección de adaptadores aunque su nombre no coincida', () => {
    const result = rankScannedDevices([dev('aa:bb', null, -70), dev('CC', 'TY', -50)], {
      showAll: false,
      lastUsedAddress: 'AA:BB'
    });
    expect(result.adapters).toHaveLength(1);
    expect(result.adapters[0]).toMatchObject({ lastUsed: true, likelyObd: false });
    expect(result.hiddenCount).toBe(1);
  });

  it('sin último usado presente en el escaneo no marca ninguno', () => {
    const result = rankScannedDevices(scan, { showAll: false, lastUsedAddress: 'ZZ' });
    expect(result.adapters.some((e) => e.lastUsed)).toBe(false);
  });

  it('empate de RSSI: orden determinista por nombre, sin nombre al final, luego dirección', () => {
    const result = rankScannedDevices(
      [dev('3', null, -60), dev('2', 'beta', -60), dev('1', 'alpha', -60), dev('0', null, -60)],
      { showAll: true }
    );
    expect(result.others.map((e) => e.device.address)).toEqual(['1', '2', '0', '3']);
  });

  it('lista vacía', () => {
    expect(rankScannedDevices([], { showAll: false })).toEqual({ adapters: [], others: [], hiddenCount: 0 });
  });
});

describe('pruneStaleDevices', () => {
  it('descarta los no vistos en la ventana y conserva los recientes, los de keepIds y los sin marca', () => {
    const now = 100_000;
    const devices = [
      dev('fresh', 'a', -50, { lastSeenAt: now - 5_000 }),
      dev('edge', 'b', -50, { lastSeenAt: now - 10_000 }),
      dev('stale', 'c', -50, { lastSeenAt: now - 10_001 }),
      dev('selected', 'd', -50, { lastSeenAt: now - 60_000 }),
      dev('unmarked', 'e', -50)
    ];
    expect(pruneStaleDevices(devices, now, 10_000, ['selected']).map((d) => d.address)).toEqual([
      'fresh',
      'edge',
      'selected',
      'unmarked'
    ]);
  });
});
