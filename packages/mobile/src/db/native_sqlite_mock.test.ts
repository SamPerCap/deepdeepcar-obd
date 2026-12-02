import { execAsync, initConnectionTables } from '@/db/database';

/** Regresión del flaky de replay_integration: la BD sin mockear debe resolver, no lanzar fuera de la promesa. */
describe('ExpoSQLite native mock (jest.setup.ts)', () => {
  it('una sentencia contra la BD sin mockear resuelve con un result set vacío', async () => {
    const res = await execAsync('PRAGMA user_version');
    expect(res.rows.length).toBe(0);
  });

  it('las migraciones (lo que dispara el flush diferido del logger) terminan sin error', async () => {
    await expect(initConnectionTables()).resolves.toBeUndefined();
  });
});
