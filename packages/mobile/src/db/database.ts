import * as SQLite from 'expo-sqlite';
import { DB_NAME } from '@/db/schema';
import { pendingMigrations } from '@/db/migrations';

/**
 * SPEC 0026 shared connection-tables access point. Opens the SAME `coche.db`
 * file as storage.ts (SPEC 0007) — two openDatabase() handles to one file are
 * harmless. Kept separate (SRP) so device/widget persistence never touches the
 * readings pipeline.
 */
const db = SQLite.openDatabase(DB_NAME);

/**
 * Promise wrapper around expo-sqlite's callback-based executeSql (v11).
 * Byte-identical to storage.ts's choke point: rejects on SQL error so callers
 * decide the resilience policy (this layer never swallows failures).
 * @param sql SQL statement (may contain ? placeholders).
 * @param params Positional bind values.
 */
export function execAsync(
  sql: string,
  params: (string | number | null)[] = []
): Promise<SQLite.SQLResultSet> {
  return new Promise((resolve, reject) => {
    db.transaction((tx) => {
      tx.executeSql(
        sql,
        params,
        (_tx, result) => resolve(result),
        (_tx, error) => {
          reject(error);
          return true; // rollback the transaction on error
        }
      );
    });
  });
}

export interface BatchStatement {
  sql: string;
  params?: (string | number | null)[];
}

/**
 * Ejecuta varias sentencias en UNA transacción (R1: el logger agrupa inserciones). Resuelve al
 * completar la última; rechaza en el primer error (la transacción hace rollback).
 */
export function execBatchAsync(statements: readonly BatchStatement[]): Promise<void> {
  if (statements.length === 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let failed = false;
    db.transaction((tx) => {
      statements.forEach((st, i) => {
        tx.executeSql(
          st.sql,
          st.params ?? [],
          () => {
            if (i === statements.length - 1 && !failed) resolve();
          },
          (_tx, error) => {
            if (!failed) {
              failed = true;
              reject(error);
            }
            return true;
          }
        );
      });
    });
  });
}

let initPromise: Promise<void> | null = null;

async function runMigrations(): Promise<void> {
  const res = await execAsync('PRAGMA user_version');
  const row = res.rows._array[0] as { user_version?: number } | undefined;
  const current = row?.user_version ?? 0;
  for (const m of pendingMigrations(current)) {
    // DDL + sello de versión en la misma transacción: o se aplica entera o no se aplica.
    await execBatchAsync([...m.statements.map((sql) => ({ sql })), { sql: `PRAGMA user_version = ${m.version}` }]);
  }
}

/**
 * Aplica las migraciones pendientes (`db/migrations.ts`, `PRAGMA user_version`). Memoizada: la
 * primera llamada del proceso hace el trabajo y el resto reutilizan la misma promesa (R1, antes
 * eran 11 transacciones por llamada). Si falla, la siguiente llamada reintenta. Llamar antes de leer.
 */
export function initConnectionTables(): Promise<void> {
  if (!initPromise) {
    initPromise = runMigrations().catch((e: unknown) => {
      initPromise = null;
      throw e;
    });
  }
  return initPromise;
}

/** Solo tests: olvida la inicialización memoizada. */
export function resetConnectionTablesForTests(): void {
  initPromise = null;
}
