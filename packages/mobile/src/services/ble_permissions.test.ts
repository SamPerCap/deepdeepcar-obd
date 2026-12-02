/**
 * Permisos de runtime BLE: el manifest declara BLUETOOTH_SCAN/CONNECT, pero
 * Android 12+ exige pedirlos en runtime y `react-native-ble-plx` no lo hace.
 * `PermissionsAndroid` se mockea entero (API nativa, no ejercitable headless).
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

/** Fija el API level que verá el módulo (Platform.Version es de solo lectura en tipos). */
function setApiLevel(level: number): void {
  Object.defineProperty(Platform, 'Version', { value: level, configurable: true });
}

describe('requiredBlePermissions (por versión de Android)', () => {
  it('pide los permisos "Nearby devices" en Android 12+ (API 31)', () => {
    expect(requiredBlePermissions(ANDROID_12_API_LEVEL)).toEqual([SCAN, CONNECT, FINE_LOCATION, PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION]);
  });

  it('pide ubicación fina por debajo de Android 12', () => {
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

  it('concede cuando el usuario acepta todos los permisos', async () => {
    requestMultiple.mockResolvedValue({ [SCAN]: GRANTED, [CONNECT]: GRANTED, [FINE_LOCATION]: GRANTED, [PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION]: GRANTED });

    const result = await ensureBlePermissions();

    expect(result.granted).toBe(true);
    expect(result.message).toBeUndefined();
    expect(requestMultiple).toHaveBeenCalledWith([SCAN, CONNECT, FINE_LOCATION, PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION]);
  });

  it('deniega con mensaje accionable cuando el usuario rechaza uno', async () => {
    requestMultiple.mockResolvedValue({ [SCAN]: GRANTED, [CONNECT]: DENIED });

    const result = await ensureBlePermissions();

    expect(result.granted).toBe(false);
    expect(result.message).toContain('inténtalo de nuevo');
  });

  it('indica cómo desbloquear en Ajustes cuando el permiso quedó bloqueado (never_ask_again)', async () => {
    requestMultiple.mockResolvedValue({ [SCAN]: NEVER_ASK_AGAIN, [CONNECT]: GRANTED });

    const result = await ensureBlePermissions();

    expect(result.granted).toBe(false);
    expect(result.message).toContain('Ajustes de Android');
  });

  it('no revienta si la solicitud nativa lanza — devuelve denegado con mensaje', async () => {
    requestMultiple.mockRejectedValue(new Error('native failure'));

    const result = await ensureBlePermissions();

    expect(result.granted).toBe(false);
    expect(result.message).toBe('No se pudieron solicitar los permisos de Bluetooth.');
  });

  it('usa ubicación fina en Android 11 (API 30)', async () => {
    setApiLevel(30);
    requestMultiple.mockResolvedValue({ [FINE_LOCATION]: GRANTED });

    const result = await ensureBlePermissions();

    expect(result.granted).toBe(true);
    expect(requestMultiple).toHaveBeenCalledWith([FINE_LOCATION]);
  });

  it('no pide nada fuera de Android (producto Android-only)', async () => {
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

  it('abre los ajustes de ubicación del sistema vía intent', async () => {
    await expect(openLocationSettings()).resolves.toBe(true);
    expect(sendIntent).toHaveBeenCalledWith('android.settings.LOCATION_SOURCE_SETTINGS');
  });

  it('devuelve false si el deep-link falla', async () => {
    sendIntent.mockRejectedValue(new Error('no activity found'));
    await expect(openLocationSettings()).resolves.toBe(false);
  });

  it('no hace nada fuera de Android', async () => {
    Object.defineProperty(Platform, 'OS', { value: 'ios', configurable: true });
    await expect(openLocationSettings()).resolves.toBe(false);
    expect(sendIntent).not.toHaveBeenCalled();
  });
});
