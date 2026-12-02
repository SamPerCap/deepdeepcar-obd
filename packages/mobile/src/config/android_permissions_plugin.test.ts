// Test del config plugin plugins/with_android_permissions.js (P1-23, auditoría 2026-11-29).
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
  it('acota BLE legado a API <= 30 y declara ubicación sin acotar (ble-plx 2.0.3 la exige en API 31+)', () => {
    const perms = byName(plugin.applyPermissions(manifestWith(['android.permission.BLUETOOTH'])));
    expect(perms['android.permission.BLUETOOTH']['android:maxSdkVersion']).toBe('30');
    expect(perms['android.permission.BLUETOOTH_ADMIN']['android:maxSdkVersion']).toBe('30');
    expect(perms['android.permission.ACCESS_FINE_LOCATION']['android:maxSdkVersion']).toBeUndefined();
    expect(perms['android.permission.ACCESS_COARSE_LOCATION']).toBeDefined();
    expect(perms['android.permission.BLUETOOTH_SCAN']['android:usesPermissionFlags']).toBeUndefined();
    expect(perms['android.permission.BLUETOOTH_CONNECT']).toBeDefined();
    expect(perms['android.permission.POST_NOTIFICATIONS']).toBeDefined();
  });

  it('no duplica permisos ya declarados y conserva los ajenos', () => {
    const out = plugin.applyPermissions(
      manifestWith(['android.permission.INTERNET', 'android.permission.BLUETOOTH_SCAN'])
    );
    const names: string[] = out.manifest['uses-permission'].map((p: Perm) => p.$['android:name']);
    expect(names.filter((n) => n === 'android.permission.BLUETOOTH_SCAN')).toHaveLength(1);
    expect(names).toContain('android.permission.INTERNET');
    expect(out.manifest.$['xmlns:tools']).toBe('http://schemas.android.com/tools');
  });

  it('elimina push/badges inyectados y la ubicación sdk-23 de ble-plx', () => {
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

  it('solo pone tools:replace cuando hay atributos que sustituir', () => {
    const perms = byName(plugin.applyPermissions(manifestWith([])));
    expect(perms['android.permission.BLUETOOTH_CONNECT']['tools:replace']).toBeUndefined();
    expect(perms['android.permission.BLUETOOTH_SCAN']['tools:replace']).toBeUndefined();
    expect(perms['android.permission.BLUETOOTH']['tools:replace']).toBe('android:maxSdkVersion');
  });
});
