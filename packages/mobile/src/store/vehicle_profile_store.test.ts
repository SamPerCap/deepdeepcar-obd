jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn() }));
const mockGet = jest.fn();
const mockStore = jest.fn();
jest.mock('@/services/vehicle_profile_repository', () => ({
  getStoredVoltageProfileId: () => mockGet(),
  storeVoltageProfileId: (id: string) => mockStore(id)
}));

import { useVehicleProfileStore, currentVoltageProfile } from './vehicle_profile_store';
import { DEFAULT_VOLTAGE_PROFILE_ID, VOLTAGE_PROFILES } from '@/core/constants/voltage_profiles';

beforeEach(() => {
  useVehicleProfileStore.setState({ voltageProfileId: DEFAULT_VOLTAGE_PROFILE_ID });
  mockGet.mockReset();
  mockStore.mockReset();
});

describe('vehicle_profile_store (P1-5)', () => {
  it('sin nada guardado usa el perfil por defecto', async () => {
    mockGet.mockResolvedValue(null);
    await useVehicleProfileStore.getState().hydrate();
    expect(currentVoltageProfile()).toBe(VOLTAGE_PROFILES[DEFAULT_VOLTAGE_PROFILE_ID]);
  });

  it('hydrate carga el perfil guardado y set lo persiste', async () => {
    mockGet.mockResolvedValue('conventional');
    await useVehicleProfileStore.getState().hydrate();
    expect(currentVoltageProfile().id).toBe('conventional');
    mockStore.mockResolvedValue(undefined);
    await useVehicleProfileStore.getState().setVoltageProfile('smart_alternator');
    expect(mockStore).toHaveBeenCalledWith('smart_alternator');
    expect(currentVoltageProfile().id).toBe('smart_alternator');
  });

  it('un fallo de BD no rompe: se queda el valor en memoria', async () => {
    mockGet.mockRejectedValue(new Error('db'));
    await useVehicleProfileStore.getState().hydrate();
    mockStore.mockRejectedValue(new Error('db'));
    await useVehicleProfileStore.getState().setVoltageProfile('conventional');
    expect(currentVoltageProfile().id).toBe('conventional');
  });
});
