// Config plugin local (auditoría 2026-11-29, P1-23): declara en el manifest solo
// los permisos que la app usa, acotados por versión de Android.
// - Android 12+ (API 31+): BLUETOOTH_SCAN + BLUETOOTH_CONNECT y, por ble-plx 2.0.3, también
//   ubicación fina y aproximada (sin neverForLocation). Ver SPEC 0055: ble-plx 3 lo evitaría.
// - Android <= 11 (API <= 30): BLUETOOTH/BLUETOOTH_ADMIN + ACCESS_FINE_LOCATION,
//   que es lo que el SO exige para escanear BLE ahí (maxSdkVersion=30).
// - POST_NOTIFICATIONS (Android 13+) para las alertas de alert_notifier.ts.
// Cuadra con services/ble_permissions.ts:requiredBlePermissions.
// - REMOVED: lo que Expo o las librerías inyectan en el merge y no usamos (push
//   FCM y badges de expo-notifications: solo hay notificaciones locales
//   inmediatas; almacenamiento externo; overlay). Se quitan con tools:node="remove".
// - react-native-ble-plx 2.x declara <uses-permission-sdk-23> de ubicación fina y
//   aproximada SIN maxSdkVersion: anularía el acotado a API <= 30; también se quita.
const { withAndroidManifest } = require('expo/config-plugins');

const LEGACY_MAX_SDK = '30';

/** [nombre, atributos extra] — orden estable para que el diff del manifest sea legible. */
const PERMISSIONS = [
  ['android.permission.BLUETOOTH', { 'android:maxSdkVersion': LEGACY_MAX_SDK }],
  ['android.permission.BLUETOOTH_ADMIN', { 'android:maxSdkVersion': LEGACY_MAX_SDK }],
  // react-native-ble-plx 2.0.3 (RxAndroidBle 1.x) exige ubicación para escanear también en API 31+
  // ('Device is not authorized to use BluetoothLE' en el primer test con móvil real, 2026-11-30).
  ['android.permission.ACCESS_FINE_LOCATION', {}],
  ['android.permission.ACCESS_COARSE_LOCATION', {}],
  ['android.permission.BLUETOOTH_SCAN', {}],
  ['android.permission.BLUETOOTH_CONNECT', {}],
  ['android.permission.POST_NOTIFICATIONS', {}]
];

const REMOVED = [
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'com.google.android.c2dm.permission.RECEIVE',
  'com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE',
  'android.permission.READ_APP_BADGE',
  'com.sec.android.provider.badge.permission.READ',
  'com.sec.android.provider.badge.permission.WRITE',
  'com.htc.launcher.permission.READ_SETTINGS',
  'com.htc.launcher.permission.UPDATE_SHORTCUT',
  'com.sonyericsson.home.permission.BROADCAST_BADGE',
  'com.sonymobile.home.permission.PROVIDER_INSERT_BADGE',
  'com.anddoes.launcher.permission.UPDATE_COUNT',
  'com.majeur.launcher.permission.UPDATE_BADGE',
  'com.huawei.android.launcher.permission.CHANGE_BADGE',
  'com.huawei.android.launcher.permission.READ_SETTINGS',
  'com.huawei.android.launcher.permission.WRITE_SETTINGS',
  'com.oppo.launcher.permission.READ_SETTINGS',
  'com.oppo.launcher.permission.WRITE_SETTINGS',
  'me.everything.badger.permission.BADGE_COUNT_READ',
  'me.everything.badger.permission.BADGE_COUNT_WRITE'
];

/** Declarados por librerías como <uses-permission-sdk-23>; se quitan enteros. */
const REMOVED_SDK23 = ['android.permission.ACCESS_FINE_LOCATION', 'android.permission.ACCESS_COARSE_LOCATION'];

function removal(name) {
  return { $: { 'android:name': name, 'tools:node': 'remove' } };
}

function applyPermissions(manifest) {
  const root = manifest.manifest;
  root.$ = root.$ || {};
  root.$['xmlns:tools'] = root.$['xmlns:tools'] || 'http://schemas.android.com/tools';
  const names = new Set([...PERMISSIONS.map(([name]) => name), ...REMOVED]);
  const kept = (root['uses-permission'] || []).filter((p) => !names.has(p.$['android:name']));
  const ours = PERMISSIONS.map(([name, attrs]) => ({
    $: {
      'android:name': name,
      ...attrs,
      // Sustituye la declaración que traiga cualquier librería (merge del manifest).
      'tools:replace': Object.keys(attrs).join(',') || undefined
    }
  }));
  for (const p of ours) {
    if (!p.$['tools:replace']) delete p.$['tools:replace'];
  }
  root['uses-permission'] = [...kept, ...ours, ...REMOVED.map(removal)];
  const sdk23 = new Set(REMOVED_SDK23);
  const keptSdk23 = (root['uses-permission-sdk-23'] || []).filter((p) => !sdk23.has(p.$['android:name']));
  root['uses-permission-sdk-23'] = [...keptSdk23, ...REMOVED_SDK23.map(removal)];
  return manifest;
}

module.exports = function withAndroidPermissions(config) {
  return withAndroidManifest(config, (cfg) => {
    cfg.modResults = applyPermissions(cfg.modResults);
    return cfg;
  });
};
module.exports.applyPermissions = applyPermissions;
module.exports.PERMISSIONS = PERMISSIONS;
module.exports.REMOVED = REMOVED;
