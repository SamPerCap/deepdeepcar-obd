import { Device } from '@/core/entities/device';
import { BLEAddress } from '@/core/value_objects/ble_address';

/**
 * SPEC 0002 (BLE Device Discovery & Pairing) — BR4: "No permitir duplicados
 * (si ya existe MAC, actualizar en lugar de crear)".
 *
 * Device.isDuplicate() lets DeviceService decide create (201) vs conflict
 * (409) before touching the repository, keeping the duplicate-detection
 * rule in the domain layer instead of the HTTP/persistence layers.
 */
describe('Device.isDuplicate() (SPEC 0002 — BR4)', () => {
  const address = (mac: string) => BLEAddress.create(mac);

  it('returns true when comparing against a device with the same BLE address', () => {
    const existing = Device.create({ name: 'Vgate iCar Pro', address: address('AA:BB:CC:DD:EE:FF') });
    const incoming = Device.create({ name: 'Vgate iCar Pro (2)', address: address('aa:bb:cc:dd:ee:ff') });

    expect(incoming.isDuplicate(existing)).toBe(true);
  });

  it('returns false when comparing against a device with a different BLE address', () => {
    const existing = Device.create({ name: 'Vgate iCar Pro', address: address('AA:BB:CC:DD:EE:FF') });
    const incoming = Device.create({ name: 'Vgate iCar Pro', address: address('11:22:33:44:55:66') });

    expect(incoming.isDuplicate(existing)).toBe(false);
  });

  it('ignores the device name when determining duplicates (MAC is the identity)', () => {
    const existing = Device.create({ name: 'My OBD Dongle', address: address('AA:BB:CC:DD:EE:FF') });
    const incoming = Device.create({ name: 'Vgate iCar Pro', address: address('AA:BB:CC:DD:EE:FF') });

    expect(incoming.isDuplicate(existing)).toBe(true);
  });

  it('is symmetric: a.isDuplicate(b) === b.isDuplicate(a)', () => {
    const a = Device.create({ name: 'Device A', address: address('AA:BB:CC:DD:EE:FF') });
    const b = Device.create({ name: 'Device B', address: address('AA:BB:CC:DD:EE:FF') });

    expect(a.isDuplicate(b)).toBe(b.isDuplicate(a));
  });

  it('a device is not considered a duplicate of a strictly different-address device list', () => {
    const target = Device.create({ name: 'Vgate iCar Pro', address: address('AA:BB:CC:DD:EE:FF') });
    const others = [
      Device.create({ name: 'Other 1', address: address('11:22:33:44:55:66') }),
      Device.create({ name: 'Other 2', address: address('22:33:44:55:66:77') })
    ];

    expect(others.some((other) => target.isDuplicate(other))).toBe(false);
  });
});
