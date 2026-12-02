import { Device } from '@/core/entities/device';
import { BLEAddress } from '@/core/value_objects/ble_address';

/**
 * SPEC 0005 (Device Management API & Persistence) — `isFavorite` domain state.
 *
 * D1/D2: `isFavorite` lives on the entity (core), defaults to `false` on
 * `create()`. D3: `setFavorite` enforces a boolean invariant as a last-line
 * domain guard, mirroring `assertValidName`.
 */
describe('Device — isFavorite (SPEC 0005)', () => {
  const validAddress = () => BLEAddress.create('AA:BB:CC:DD:EE:FF');

  it('RF4 base: create() defaults isFavorite to false', () => {
    const device = Device.create({ name: 'Vgate iCar Pro', address: validAddress() });

    expect(device.isFavorite).toBe(false);
  });

  it('CA4: setFavorite(true) marks the device as favorite', () => {
    const device = Device.create({ name: 'Vgate iCar Pro', address: validAddress() });

    device.setFavorite(true);

    expect(device.isFavorite).toBe(true);
  });

  it('CA4: setFavorite(false) after true reverts to non-favorite', () => {
    const device = Device.create({ name: 'Vgate iCar Pro', address: validAddress() });

    device.setFavorite(true);
    device.setFavorite(false);

    expect(device.isFavorite).toBe(false);
  });

  it('D3: setFavorite(<non-boolean>) throws and leaves isFavorite unchanged', () => {
    const device = Device.create({ name: 'Vgate iCar Pro', address: validAddress() });

    expect(() => device.setFavorite('yes' as unknown as boolean)).toThrow();
    expect(device.isFavorite).toBe(false);
  });
});
