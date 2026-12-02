/**
 * BLE runtime permissions: the manifest declares BLUETOOTH_SCAN/CONNECT, but
 * Android 12+ requires requesting them at runtime and `react-native-ble-plx` does not.
 * `PermissionsAndroid` is mocked entirely (native API, not exercisable headless).
 */
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn()
}));

import { PermissionsAndroid, Platform, Linking } from 'react-native';
import {
  ensureBlePermissions,
  requiredBlePermissions,
  openLocationSettings,
  ANDROID_12_API_LEVEL
} from './ble_permissions';

const SCAN = PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN;
const CONNECT = PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT;
const FINE_LOCATION = PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION;
const { GRANTED, DENIED, NEVER_ASK_AGAIN } = PermissionsAndroid.RESULTS;

/** Sets the API level the module will see (Platform.Version is read-only in the types). */
function setApiLevel(level: number): void {
  Object.defineProperty(Platform, 'Version', { value: level, configurable: true });
}

describe('requiredBlePermissions (by Android version)', () => {
  it('requests the "Nearby devices" permissions on Android 12+ (API 31)', () => {
    expect(requiredBlePermissions(ANDROID_12_API_LEVEL)).toEqual([SCAN, CONNECT, FINE_LOCATION, PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION]);
  });

  it('requests fine location below Android 12', () => {
    expect(requiredBlePermissions(30)).toEqual([FINE_LOCATION]);
  });
});

describe('ensureBlePermissions', () => {
  let requestMultiple: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    setApiLevel(33);
    requestMultiple = jest.spyOn(PermissionsAndroid, 'requestMultiple');
  });

  afterEach(() => {
    requestMultiple.mockRestore();
  });

  it('grants when the user accepts all permissions', async () => {
    requestMultiple.mockResolvedValue({ [SCAN]: GRANTED, [CONNECT]: GRANTED, [FINE_LOCATION]: GRANTED, [PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION]: GRANTED });

    const result = await ensureBlePermissions();

    expect(result.granted).toBe(true);
    expect(result.message).toBeUndefined();
    expect(requestMultiple).toHaveBeenCalledWith([SCAN, CONNECT, FINE_LOCATION, PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION]);
  });

  it('denies with an actionable message when the user rejects one', async () => {
    requestMultiple.mockResolvedValue({ [SCAN]: GRANTED, [CONNECT]: DENIED });

    const result = await ensureBlePermissions();

    expect(result.granted).toBe(false);
    expect(result.message).toContain('inténtalo de nuevo');
  });

  it('explains how to unblock in Settings when the permission got blocked (never_ask_again)', async () => {
    requestMultiple.mockResolvedValue({ [SCAN]: NEVER_ASK_AGAIN, [CONNECT]: GRANTED });

    const result = await ensureBlePermissions();

    expect(result.granted).toBe(false);
    expect(result.message).toContain('Ajustes de Android');
  });

  it('does not blow up if the native request throws — returns denied with a message', async () => {
    requestMultiple.mockRejectedValue(new Error('native failure'));

    const result = await ensureBlePermissions();

    expect(result.granted).toBe(false);
    expect(result.message).toBe('No se pudieron solicitar los permisos de Bluetooth.');
  });

  it('uses fine location on Android 11 (API 30)', async () => {
    setApiLevel(30);
    requestMultiple.mockResolvedValue({ [FINE_LOCATION]: GRANTED });

    const result = await ensureBlePermissions();

    expect(result.granted).toBe(true);
    expect(requestMultiple).toHaveBeenCalledWith([FINE_LOCATION]);
  });

  it('requests nothing outside Android (Android-only product)', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });

    const result = await ensureBlePermissions();

    expect(result.granted).toBe(true);
    expect(requestMultiple).not.toHaveBeenCalled();
  });
});

describe('openLocationSettings', () => {
  let sendIntent: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    sendIntent = jest.spyOn(Linking, 'sendIntent').mockResolvedValue(undefined);
  });

  afterEach(() => {
    sendIntent.mockRestore();
  });

  it('opens the system location settings via intent', async () => {
    await expect(openLocationSettings()).resolves.toBe(true);
    expect(sendIntent).toHaveBeenCalledWith('android.settings.LOCATION_SOURCE_SETTINGS');
  });

  it('returns false if the deep link fails', async () => {
    sendIntent.mockRejectedValue(new Error('no activity found'));
    await expect(openLocationSettings()).resolves.toBe(false);
  });

  it('does nothing outside Android', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    await expect(openLocationSettings()).resolves.toBe(false);
    expect(sendIntent).not.toHaveBeenCalled();
  });
});
