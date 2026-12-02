/**
 * Native ExpoSQLite mock for Jest. jest-expo leaves `exec` resolving `undefined`, and expo-sqlite
 * does `nativeResultSets.map(...)` inside a `.then`: the resulting TypeError is an unowned
 * rejection that Jest attributes to whichever test is running at that moment (intermittent failure of
 * replay_integration.test.ts). It is triggered by the deferred flush of `lib/logger` -> `log_repository`
 * (LOG_FLUSH_MS timer) from any test that renders code that logs. Here each
 * statement returns an empty, well-formed result set: the "real" DB of the tests stays inert.
 * Tests that need data keep mocking `@/db/database` or the repository.
 */
import { requireNativeModule } from 'expo-modules-core';

const native = requireNativeModule('ExpoSQLite') as Record<string, unknown>;
const emptyResults = (_name: string, queries: unknown[]): Promise<unknown[]> =>
  Promise.resolve(queries.map(() => [null, undefined, 0, [], []]));
native.exec = jest.fn(emptyResults);
native.execRawQuery = jest.fn(emptyResults);
