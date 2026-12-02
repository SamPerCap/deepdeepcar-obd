const mockCtor = jest.fn();
jest.mock('react-native-ble-plx', () => ({
  BleManager: jest.fn().mockImplementation(() => {
    mockCtor();
    return {};
  })
}));
jest.mock('@/lib/logger', () => ({ logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logDebug: jest.fn() }));

import { getSharedBleManager, resetSharedBleManagerForTests } from './shared_ble_manager';
import { createVgateStack } from './vgate_stack';
import { BLEScanner } from '@/services/ble_scanner';

describe('getSharedBleManager (auditoría C3)', () => {
  beforeEach(() => {
    resetSharedBleManagerForTests();
    mockCtor.mockClear();
  });

  it('devuelve siempre la misma instancia', () => {
    expect(getSharedBleManager()).toBe(getSharedBleManager());
    expect(mockCtor).toHaveBeenCalledTimes(1);
  });

  it('escáner y varias pilas de conexión comparten un solo BleManager', () => {
    new BLEScanner();
    createVgateStack();
    createVgateStack();
    expect(mockCtor).toHaveBeenCalledTimes(1);
  });
});
