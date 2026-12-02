import { PermissionsAndroid, Platform, Linking, type Permission } from 'react-native';
import { logInfo, logWarn, logError } from '@/lib/logger';

/**
 * System prerequisites for BLE: runtime permissions + OS switches.
 * The manifest declares the permissions, but since Android 12 (API 31)
 * `BLUETOOTH_SCAN`/`BLUETOOTH_CONNECT` are runtime permissions and must be requested
 * explicitly: `react-native-ble-plx` does NOT request them on its own, and without
 * them `startDeviceScan` fails without finding anything. Besides, BLE scanning
 * requires the system Location switch to be on (see
 * `openLocationSettings`). Single import point of `PermissionsAndroid`/`Linking`
 * for this (SRP, same pattern as `clipboard.ts` with expo-clipboard).
 */

/** Android intent action that directly opens the location settings. */
const LOCATION_SETTINGS_ACTION = 'android.settings.LOCATION_SOURCE_SETTINGS';

/** API level at which Android 12 introduces the "Nearby devices" permissions. */
export const ANDROID_12_API_LEVEL = 31;

const DENIED_MESSAGE =
  'Se necesitan permisos de Bluetooth para buscar el adaptador. Acepta la solicitud e inténtalo de nuevo.';
const BLOCKED_MESSAGE =
  'Permisos de Bluetooth bloqueados. Actívalos a mano en Ajustes de Android > Aplicaciones > DeepDeepCar > Permisos (Dispositivos cercanos y Ubicación).';
const REQUEST_FAILED_MESSAGE = 'No se pudieron solicitar los permisos de Bluetooth.';

export interface BlePermissionResult {
  granted: boolean;
  /** Message ready to show to the user when `granted` is false. */
  message?: string;
}

/**
 * Permissions required by Android version: 12+ uses the "Nearby devices" ones;
 * below that, BLE scanning is authorised through fine location.
 */
export function requiredBlePermissions(apiLevel: number): Permission[] {
  if (apiLevel >= ANDROID_12_API_LEVEL) {
    return [
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      // ble-plx 2.0.3 checks location before scanning even on Android 12+;
      // Android 12 requires requesting fine and coarse together.
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION
    ];
  }
  return [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
}

/** Current Android API level (Platform.Version is numeric on Android). */
function currentApiLevel(): number {
  return typeof Platform.Version === 'number' ? Platform.Version : Number.parseInt(String(Platform.Version), 10);
}

/** Translates the requestMultiple result into granted + user message. */
function summarize(
  outcome: Record<string, string>,
  permissions: readonly Permission[]
): BlePermissionResult {
  const denied = permissions.filter((p) => outcome[p] !== PermissionsAndroid.RESULTS.GRANTED);
  if (denied.length === 0) {
    logInfo('ble_permissions', 'permissions granted', { permissions });
    return { granted: true };
  }
  const blocked = denied.some((p) => outcome[p] === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN);
  logWarn('ble_permissions', 'permissions denied', { denied, blocked });
  return { granted: false, message: blocked ? BLOCKED_MESSAGE : DENIED_MESSAGE };
}

/**
 * Checks and requests the permissions needed to scan/connect over BLE.
 * Idempotent: if already granted, Android resolves without showing a dialog.
 * On non-Android platforms there is nothing to request (the product is Android-only).
 */
export async function ensureBlePermissions(): Promise<BlePermissionResult> {
  if (Platform.OS !== 'android') {
    return { granted: true };
  }
  const permissions = requiredBlePermissions(currentApiLevel());
  try {
    const outcome = await PermissionsAndroid.requestMultiple(permissions);
    return summarize(outcome as unknown as Record<string, string>, permissions);
  } catch (error) {
    logError('ble_permissions', 'permission request failed', { error: String(error) });
    return { granted: false, message: REQUEST_FAILED_MESSAGE };
  }
}

/**
 * Opens the system Location settings screen (the GPS switch),
 * which Android BLE scanning requires to be on. It cannot be enabled via API nor
 * requested with a permission dialog without extra native dependencies; the best
 * without them is to leave the user one tap away from the switch. Returns false if the
 * deep link fails (does not leave the caller unaware).
 */
export async function openLocationSettings(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return false;
  }
  try {
    await Linking.sendIntent(LOCATION_SETTINGS_ACTION);
    logInfo('ble_permissions', 'opened location settings');
    return true;
  } catch (error) {
    logError('ble_permissions', 'failed to open location settings', { error: String(error) });
    return false;
  }
}
