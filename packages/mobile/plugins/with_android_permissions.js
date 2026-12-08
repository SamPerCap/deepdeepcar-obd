// Local config plugin (audit 2026-11-29, P1-23): declares in the manifest only
// the permissions the app uses, scoped by Android version.
// - Android 12+ (API 31+): BLUETOOTH_SCAN + BLUETOOTH_CONNECT and, because of ble-plx 2.0.3, also
//   fine and coarse location (without neverForLocation). See SPEC 0055: ble-plx 3 would avoid it.
// - Android <= 11 (API <= 30): BLUETOOTH/BLUETOOTH_ADMIN + ACCESS_FINE_LOCATION,
//   which is what the OS requires to scan BLE there (maxSdkVersion=30).
// - POST_NOTIFICATIONS (Android 13+) for the alerts in alert_notifier.ts.
// - SPEC 0078 background trip: FOREGROUND_SERVICE (+ FOREGROUND_SERVICE_CONNECTED_DEVICE, required
//   with targetSdk 34 for the `connectedDevice` type, declared ahead of SPEC 0055) for the
//   react-native-background-actions service, and WAKE_LOCK for the partial wake lock RN's
//   HeadlessJsTaskService takes while the trip's task runs. The service element gets
//   foregroundServiceType="connectedDevice" (the BLE adapter) and is not exported.
// Matches services/ble_permissions.ts:requiredBlePermissions.
// - REMOVED: what Expo or the libraries inject during the merge and we do not use (FCM
//   push and expo-notifications badges: there are only immediate local notifications;
//   external storage; overlay). Removed with tools:node="remove".
// - react-native-ble-plx 2.x declares <uses-permission-sdk-23> for fine and coarse
//   location WITHOUT maxSdkVersion: it would override the API <= 30 scoping; it is removed too.
// - SPEC 0078 build fix: react-native-background-actions 4.0.1 references API 34 symbols
//   (Build.VERSION_CODES.UPSIDE_DOWN_CAKE, PendingIntent.FLAG_ALLOW_UNSAFE_IMPLICIT_INTENT), so
//   javac needs compileSdk 34. Only compileSdk is raised; targetSdk stays at the Expo 49 default.
const { withAndroidManifest, withGradleProperties } = require('expo/config-plugins');

const COMPILE_SDK = '34';

const LEGACY_MAX_SDK = '30';

/** [name, extra attributes] — stable order so the manifest diff stays readable. */
const PERMISSIONS = [
  ['android.permission.BLUETOOTH', { 'android:maxSdkVersion': LEGACY_MAX_SDK }],
  ['android.permission.BLUETOOTH_ADMIN', { 'android:maxSdkVersion': LEGACY_MAX_SDK }],
  // react-native-ble-plx 2.0.3 (RxAndroidBle 1.x) requires location to scan on API 31+ as well
  // ('Device is not authorized to use BluetoothLE' on the first test with a real phone, 2026-11-30).
  ['android.permission.ACCESS_FINE_LOCATION', {}],
  ['android.permission.ACCESS_COARSE_LOCATION', {}],
  ['android.permission.BLUETOOTH_SCAN', {}],
  ['android.permission.BLUETOOTH_CONNECT', {}],
  ['android.permission.POST_NOTIFICATIONS', {}],
  ['android.permission.FOREGROUND_SERVICE', {}],
  ['android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE', {}],
  ['android.permission.WAKE_LOCK', {}]
];

/** SPEC 0078: the library's foreground service, typed for the BLE adapter. */
const TRIP_SERVICE = 'com.asterinet.react.bgactions.RNBackgroundActionsTask';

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

/** Declared by libraries as <uses-permission-sdk-23>; removed entirely. */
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
      // Replaces the declaration any library brings (manifest merge).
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
  applyTripService(root);
  return manifest;
}

function applyTripService(root) {
  root.application = root.application && root.application.length > 0 ? root.application : [{ $: {} }];
  const app = root.application[0];
  const services = (app.service || []).filter((s) => s.$['android:name'] !== TRIP_SERVICE);
  services.push({
    $: {
      'android:name': TRIP_SERVICE,
      'android:foregroundServiceType': 'connectedDevice',
      'android:exported': 'false'
    }
  });
  app.service = services;
}

/** Sets android.compileSdkVersion in gradle.properties (read by android/build.gradle). */
function applyCompileSdk(props) {
  const key = 'android.compileSdkVersion';
  const kept = props.filter((p) => !(p.type === 'property' && p.key === key));
  return [...kept, { type: 'property', key, value: COMPILE_SDK }];
}

module.exports = function withAndroidPermissions(config) {
  const withManifest = withAndroidManifest(config, (cfg) => {
    cfg.modResults = applyPermissions(cfg.modResults);
    return cfg;
  });
  return withGradleProperties(withManifest, (cfg) => {
    cfg.modResults = applyCompileSdk(cfg.modResults);
    return cfg;
  });
};
module.exports.applyPermissions = applyPermissions;
module.exports.applyCompileSdk = applyCompileSdk;
module.exports.COMPILE_SDK = COMPILE_SDK;
module.exports.PERMISSIONS = PERMISSIONS;
module.exports.REMOVED = REMOVED;
module.exports.TRIP_SERVICE = TRIP_SERVICE;
