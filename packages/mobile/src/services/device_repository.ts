import { execAsync, initConnectionTables } from '@/db/database';
import { PAIRED_DEVICES_TABLE } from '@/db/schema';

export type PairedDeviceType = 'BLE' | 'Serial' | 'WiFi';

/** Dispositivo emparejado persistido localmente (RF0). Reemplaza DeviceDTO para este flujo. */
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

/** Lectura local ordenada por recencia (más reciente primero). initConnectionTables() se llama dentro. */
export async function getSavedDevices(): Promise<PairedDevice[]> {
  await initConnectionTables();
  const result = await execAsync(
    `SELECT address, name, type, last_connected_at FROM ${PAIRED_DEVICES_TABLE} ORDER BY last_connected_at DESC`
  );
  return (result.rows._array as PairedDeviceRow[]).map(rowToDevice);
}

/** Upsert por address. Bumpea last_connected_at a `now`. Devuelve el registro persistido. */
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

/** Bumpea last_connected_at del address dado (recencia) y devuelve el registro. null si no existe. */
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
