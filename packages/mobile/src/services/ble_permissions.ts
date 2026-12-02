import { PermissionsAndroid, Platform, Linking, type Permission } from 'react-native';
import { logInfo, logWarn, logError } from '@/lib/logger';

/**
 * Prerrequisitos de sistema para BLE: permisos de runtime + interruptores del SO.
 * El manifest declara los permisos, pero desde Android 12 (API 31)
 * `BLUETOOTH_SCAN`/`BLUETOOTH_CONNECT` son de runtime y hay que pedirlos
 * explícitamente: `react-native-ble-plx` NO los solicita por su cuenta, y sin
 * ellos `startDeviceScan` falla sin encontrar nada. Aparte, el escaneo BLE
 * exige el interruptor de Ubicación del sistema encendido (ver
 * `openLocationSettings`). Único punto de import de `PermissionsAndroid`/`Linking`
 * para esto (SRP, mismo patrón que `clipboard.ts` con expo-clipboard).
 */

/** Acción de intent de Android que abre directamente los ajustes de ubicación. */
const LOCATION_SETTINGS_ACTION = 'android.settings.LOCATION_SOURCE_SETTINGS';

/** API level en el que Android 12 introduce los permisos "Nearby devices". */
export const ANDROID_12_API_LEVEL = 31;

const DENIED_MESSAGE =
  'Se necesitan permisos de Bluetooth para buscar el adaptador. Acepta la solicitud e inténtalo de nuevo.';
const BLOCKED_MESSAGE =
  'Permisos de Bluetooth bloqueados. Actívalos a mano en Ajustes de Android > Aplicaciones > DeepDeepCar > Permisos (Dispositivos cercanos y Ubicación).';
const REQUEST_FAILED_MESSAGE = 'No se pudieron solicitar los permisos de Bluetooth.';

export interface BlePermissionResult {
  granted: boolean;
  /** Mensaje listo para mostrar al usuario cuando `granted` es false. */
  message?: string;
}

/**
 * Permisos requeridos según la versión de Android: 12+ usa los de "Dispositivos
 * cercanos"; por debajo, el escaneo BLE se autoriza vía ubicación fina.
 */
export function requiredBlePermissions(apiLevel: number): Permission[] {
  if (apiLevel >= ANDROID_12_API_LEVEL) {
    return [
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      // ble-plx 2.0.3 comprueba ubicación antes de escanear incluso en Android 12+;
      // Android 12 exige pedir fina y aproximada juntas.
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
      PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION
    ];
  }
  return [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
}

/** API level de Android en curso (Platform.Version es numérico en Android). */
function currentApiLevel(): number {
  return typeof Platform.Version === 'number' ? Platform.Version : Number.parseInt(String(Platform.Version), 10);
}

/** Traduce el resultado de requestMultiple a granted + mensaje de usuario. */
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
 * Comprueba y solicita los permisos necesarios para escanear/conectar por BLE.
 * Idempotente: si ya están concedidos, Android resuelve sin mostrar diálogo.
 * En plataformas no-Android no hay nada que pedir (el producto es Android-only).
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
 * Abre la pantalla de ajustes de Ubicación del sistema (el interruptor de GPS),
 * que el escaneo BLE de Android exige encendido. No se puede activar por API ni
 * pedir con un diálogo de permiso sin dependencias nativas extra; lo mejor sin
 * ellas es dejar al usuario a un toque del interruptor. Devuelve false si el
 * deep-link falla (no deja al llamador sin saberlo).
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
