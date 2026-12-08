// Test of the config plugin plugins/with_android_permissions.js (Audit P1-23, 2026-11-29).
// eslint-disable-next-line @typescript-eslint/no-var-requires
const plugin = require('../../plugins/with_android_permissions');

type Perm = { $: Record<string, string> };

function manifestWith(perms: string[]) {
  return {
    manifest: {
      $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
      'uses-permission': perms.map((name) => ({ $: { 'android:name': name } }))
    }
  };
}

function byName(manifest: { manifest: { 'uses-permission': Perm[] } }) {
  return Object.fromEntries(manifest.manifest['uses-permission'].map((p) => [p.$['android:name'], p.$]));
}

describe('with_android_permissions', () => {
  it('scopes legacy BLE to API <= 30 and declares unscoped location (ble-plx 2.0.3 requires it on API 31+)', () => {
    const perms = byName(plugin.applyPermissions(manifestWith(['android.permission.BLUETOOTH'])));
    expect(perms['android.permission.BLUETOOTH']['android:maxSdkVersion']).toBe('30');
    expect(perms['android.permission.BLUETOOTH_ADMIN']['android:maxSdkVersion']).toBe('30');
    expect(perms['android.permission.ACCESS_FINE_LOCATION']['android:maxSdkVersion']).toBeUndefined();
    expect(perms['android.permission.ACCESS_COARSE_LOCATION']).toBeDefined();
    expect(perms['android.permission.BLUETOOTH_SCAN']['android:usesPermissionFlags']).toBeUndefined();
    expect(perms['android.permission.BLUETOOTH_CONNECT']).toBeDefined();
    expect(perms['android.permission.POST_NOTIFICATIONS']).toBeDefined();
  });

  it('does not duplicate already declared permissions and keeps foreign ones', () => {
    const out = plugin.applyPermissions(
      manifestWith(['android.permission.INTERNET', 'android.permission.BLUETOOTH_SCAN'])
    );
    const names: string[] = out.manifest['uses-permission'].map((p: Perm) => p.$['android:name']);
    expect(names.filter((n) => n === 'android.permission.BLUETOOTH_SCAN')).toHaveLength(1);
    expect(names).toContain('android.permission.INTERNET');
    expect(out.manifest.$['xmlns:tools']).toBe('http://schemas.android.com/tools');
  });

  it('removes injected push/badges and the sdk-23 location from ble-plx', () => {
    const out = plugin.applyPermissions(manifestWith(['com.google.android.c2dm.permission.RECEIVE']));
    const perms = byName(out);
    expect(perms['com.google.android.c2dm.permission.RECEIVE']['tools:node']).toBe('remove');
    expect(perms['android.permission.RECEIVE_BOOT_COMPLETED']['tools:node']).toBe('remove');
    const sdk23 = out.manifest['uses-permission-sdk-23'].map((p: Perm) => p.$);
    expect(sdk23).toEqual(
      expect.arrayContaining([
        { 'android:name': 'android.permission.ACCESS_FINE_LOCATION', 'tools:node': 'remove' },
        { 'android:name': 'android.permission.ACCESS_COARSE_LOCATION', 'tools:node': 'remove' }
      ])
    );
  });

  it('only sets tools:replace when there are attributes to replace', () => {
    const perms = byName(plugin.applyPermissions(manifestWith([])));
    expect(perms['android.permission.BLUETOOTH_CONNECT']['tools:replace']).toBeUndefined();
    expect(perms['android.permission.BLUETOOTH_SCAN']['tools:replace']).toBeUndefined();
    expect(perms['android.permission.BLUETOOTH']['tools:replace']).toBe('android:maxSdkVersion');
  });

  it('SPEC 0078: declares the foreground service permissions and types the trip service as connectedDevice', () => {
    const perms = byName(plugin.applyPermissions(manifestWith([])));
    expect(perms['android.permission.FOREGROUND_SERVICE']).toBeDefined();
    expect(perms['android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE']).toBeDefined();
    expect(perms['android.permission.WAKE_LOCK']).toBeDefined();
    const out = plugin.applyPermissions(manifestWith([]));
    expect(out.manifest.application[0].service).toEqual([
      {
        $: {
          'android:name': 'com.asterinet.react.bgactions.RNBackgroundActionsTask',
          'android:foregroundServiceType': 'connectedDevice',
          'android:exported': 'false'
        }
      }
    ]);
  });

  it('SPEC 0078: keeps other services and does not duplicate the trip service when applied twice', () => {
    const manifest = manifestWith([]) as ReturnType<typeof manifestWith> & { manifest: { application?: unknown[] } };
    manifest.manifest.application = [{ $: { 'android:name': '.MainApplication' }, service: [{ $: { 'android:name': 'other.Service' } }] }];
    const out = plugin.applyPermissions(plugin.applyPermissions(manifest));
    const names = out.manifest.application[0].service.map((s: Perm) => s.$['android:name']);
    expect(names).toEqual(['other.Service', plugin.TRIP_SERVICE]);
    expect(out.manifest.application[0].$['android:name']).toBe('.MainApplication');
  });

  it('raises compileSdk to 34 for react-native-background-actions, replacing any previous value', () => {
    const out = plugin.applyCompileSdk([
      { type: 'comment', value: 'x' },
      { type: 'property', key: 'android.compileSdkVersion', value: '33' },
      { type: 'property', key: 'hermesEnabled', value: 'true' }
    ]);
    const sdk = out.filter((p: { key?: string }) => p.key === 'android.compileSdkVersion');
    expect(sdk).toEqual([{ type: 'property', key: 'android.compileSdkVersion', value: '34' }]);
    expect(out.some((p: { key?: string }) => p.key === 'hermesEnabled')).toBe(true);
    expect(out.some((p: { key?: string }) => p.key === 'android.targetSdkVersion')).toBe(false);
  });
});
