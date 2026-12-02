import { execAsync, initConnectionTables } from '@/db/database';
import { PAIRED_DEVICES_TABLE } from '@/db/schema';

export type PairedDeviceType = 'BLE' | 'Serial' | 'WiFi';

/** Paired device persisted locally (RF0). Replaces DeviceDTO for this flow. */
export interface PairedDevice {
  address: string;
  name: string;
  type: PairedDeviceType;
  lastConnectedAt: number; // epoch ms
}

export interface SaveDeviceInput {
  address: string;
  name: string;
  type: PairedDeviceType;
}

interface PairedDeviceRow {
  address: string;
  name: string;
  type: string;
  last_connected_at: number;
}

/** Maps a raw SQLite row to the domain shape (snake_case → camelCase). */
function rowToDevice(row: PairedDeviceRow): PairedDevice {
  return {
    address: row.address,
    name: row.name,
    type: row.type as PairedDeviceType,
    lastConnectedAt: row.last_connected_at
  };
}

/** Local read ordered by recency (most recent first). initConnectionTables() is called inside. */
export async function getSavedDevices(): Promise<PairedDevice[]> {
  await initConnectionTables();
  const result = await execAsync(
    `SELECT address, name, type, last_connected_at FROM ${PAIRED_DEVICES_TABLE} ORDER BY last_connected_at DESC`
  );
  return (result.rows._array as PairedDeviceRow[]).map(rowToDevice);
}

/** Upsert by address. Bumps last_connected_at to `now`. Returns the persisted record. */
export async function saveDevice(input: SaveDeviceInput, now: number = Date.now()): Promise<PairedDevice> {
  await initConnectionTables();
  await execAsync(
    `INSERT INTO ${PAIRED_DEVICES_TABLE} (address, name, type, last_connected_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(address) DO UPDATE SET
       name = excluded.name, type = excluded.type, last_connected_at = excluded.last_connected_at;`,
    [input.address, input.name, input.type, now]
  );
  return { ...input, lastConnectedAt: now };
}

/** Bumps last_connected_at of the given address (recency) and returns the record. null if it does not exist. */
export async function reconnectDevice(address: string, now: number = Date.now()): Promise<PairedDevice | null> {
  await initConnectionTables();
  const update = await execAsync(
    `UPDATE ${PAIRED_DEVICES_TABLE} SET last_connected_at = ? WHERE address = ?`,
    [now, address]
  );
  if (update.rowsAffected === 0) {
    return null;
  }
  const result = await execAsync(
    `SELECT address, name, type, last_connected_at FROM ${PAIRED_DEVICES_TABLE} WHERE address = ?`,
    [address]
  );
  const rows = result.rows._array as PairedDeviceRow[];
  return rows.length > 0 ? rowToDevice(rows[0]) : null;
}
