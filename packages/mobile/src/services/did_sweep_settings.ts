import { execAsync, initConnectionTables } from '@/db/database';
import { APP_META_TABLE } from '@/db/schema';
import { DEFAULT_SWEEP_ORDER } from '@/config/did_sweep_ranges';

/** SPEC 0071 RF1/RF5 — settings of the background DID sweep, in app_meta (no migration). */
const ENABLED_KEY = 'did_sweep_background';
const ORDER_KEY = 'did_sweep_order';

async function read(key: string): Promise<string | null> {
  await initConnectionTables();
  const res = await execAsync(`SELECT value FROM ${APP_META_TABLE} WHERE key = ?`, [key]);
  const value = (res.rows._array[0] as { value?: unknown } | undefined)?.value;
  return typeof value === 'string' ? value : null;
}

async function write(key: string, value: string): Promise<void> {
  await initConnectionTables();
  await execAsync(`INSERT OR REPLACE INTO ${APP_META_TABLE} (key, value) VALUES (?, ?)`, [key, value]);
}

/** «Explorar centralitas en segundo plano»: on unless the user turned it off. A read failure = on. */
export async function getSweepBackgroundEnabled(): Promise<boolean> {
  try {
    return (await read(ENABLED_KEY)) !== '0';
  } catch {
    return true;
  }
}

export const setSweepBackgroundEnabled = (on: boolean): Promise<void> => write(ENABLED_KEY, on ? '1' : '0');

/** Pure: a stored order (JSON array of unit addresses) or the default. */
export function parseSweepOrder(raw: string | null): string[] {
  if (raw === null) return [...DEFAULT_SWEEP_ORDER];
  try {
    const v: unknown = JSON.parse(raw);
    if (Array.isArray(v) && v.every((u) => typeof u === 'string' && /^[0-9A-F]{3}$/i.test(u))) return v.map((u: string) => u.toUpperCase());
  } catch {
    /* fall through */
  }
  return [...DEFAULT_SWEEP_ORDER];
}

export async function getSweepOrder(): Promise<string[]> {
  try {
    return parseSweepOrder(await read(ORDER_KEY));
  } catch {
    return [...DEFAULT_SWEEP_ORDER];
  }
}

export const setSweepOrder = (order: readonly string[]): Promise<void> => write(ORDER_KEY, JSON.stringify(order.map((u) => u.toUpperCase())));
