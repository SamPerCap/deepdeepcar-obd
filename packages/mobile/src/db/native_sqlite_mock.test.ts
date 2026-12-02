import { execAsync, initConnectionTables } from '@/db/database';

/** Regression of the replay_integration flaky test: the unmocked DB must resolve, not throw outside the promise. */
describe('ExpoSQLite native mock (jest.setup.ts)', () => {
  it('a statement against the unmocked DB resolves with an empty result set', async () => {
    const res = await execAsync('PRAGMA user_version');
    expect(res.rows.length).toBe(0);
  });

  it('migrations (what triggers the logger deferred flush) finish without error', async () => {
    await expect(initConnectionTables()).resolves.toBeUndefined();
  });
});
