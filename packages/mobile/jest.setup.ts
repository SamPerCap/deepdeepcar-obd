/**
 * Mock nativo de ExpoSQLite para Jest. jest-expo deja `exec` resolviendo `undefined`, y expo-sqlite
 * hace `nativeResultSets.map(...)` dentro de un `.then`: el TypeError resultante es un rechazo sin
 * dueño que Jest atribuye al test que esté corriendo en ese momento (fallo intermitente de
 * replay_integration.test.ts). Lo dispara el flush diferido de `lib/logger` -> `log_repository`
 * (temporizador LOG_FLUSH_MS) desde cualquier test que renderice código que loguee. Aquí cada
 * sentencia devuelve un result set vacío y bien formado: la BD "real" de los tests queda inerte.
 * Los tests que necesitan datos siguen mockeando `@/db/database` o el repositorio.
 */
import { requireNativeModule } from 'expo-modules-core';

const native = requireNativeModule('ExpoSQLite') as Record<string, unknown>;
const emptyResults = (_name: string, queries: unknown[]): Promise<unknown[]> =>
  Promise.resolve(queries.map(() => [null, undefined, 0, [], []]));
native.exec = jest.fn(emptyResults);
native.execRawQuery = jest.fn(emptyResults);
