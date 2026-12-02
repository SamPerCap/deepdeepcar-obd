/**
 * Classification and ordering of the BLE scan list (Devices screen).
 *
 * A real scan shows ~20 devices (TVs, bands, most of them "sin nombre")
 * and the user does not know which one is their adapter. Here it is decided,
 * in a pure and testable way, which entries are a "likely OBD adapter"
 * (by advertised name or by typical ELM327 BLE service UUID), which one is
 * the last used adapter and what is hidden by default.
 */

/** Minimal entry the classification needs (compatible with `ScannedDevice`). */
export interface RankableDevice {
  id: string;
  address: string;
  name: string | null;
  rssi: number;
  /** Advertised service UUIDs; absent if the scan does not expose them. */
  serviceUUIDs?: string[] | null;
  /** epoch ms of the last time it was seen in the current scan. */
  lastSeenAt?: number;
}

/**
 * Name fragments of known BLE OBD adapters (lowercase, without
 * separators). The Vgate iCar Pro BLE advertises `IOS-Vlink`.
 */
export const OBD_NAME_PATTERNS: readonly string[] = [
  'vlink',
  'vgate',
  'icar',
  'obd',
  'elm',
  'veepeak',
  'konnwei',
  'carista',
  'vlinker',
  'obdlink',
  'kiwi'
];

/**
 * Typical short GATT service UUIDs of BLE ELM327s (FFF0/FFE0 of the generic
 * BLE serial modules, 18F0 of the Vgate/OBDLink).
 */
export const OBD_SERVICE_UUIDS: readonly string[] = ['fff0', 'ffe0', '18f0'];

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Short UUID (16 bits) in lowercase: accepts `FFF0` or `0000fff0-0000-1000-8000-00805f9b34fb`. */
function shortUuid(uuid: string): string {
  const lower = uuid.toLowerCase();
  const full = /^0000([0-9a-f]{4})-0000-1000-8000-00805f9b34fb$/.exec(lower);
  return full ? full[1] : lower;
}

export function matchesObdName(name: string | null): boolean {
  if (!name) {
    return false;
  }
  const normalized = normalizeName(name);
  return OBD_NAME_PATTERNS.some((pattern) => normalized.includes(pattern));
}

export function hasObdServiceUuid(serviceUUIDs: string[] | null | undefined): boolean {
  return (serviceUUIDs ?? []).some((uuid) => OBD_SERVICE_UUIDS.includes(shortUuid(uuid)));
}

export function isLikelyObdAdapter(device: RankableDevice): boolean {
  return matchesObdName(device.name) || hasObdServiceUuid(device.serviceUUIDs);
}

export interface RankedDevice<T extends RankableDevice> {
  device: T;
  likelyObd: boolean;
  lastUsed: boolean;
}

export interface RankedDeviceList<T extends RankableDevice> {
  /** Likely OBD adapters (and the last used), last used first and then by signal. */
  adapters: RankedDevice<T>[];
  /** The rest, by signal; empty if `showAll` is false. */
  others: RankedDevice<T>[];
  /** How many devices stay hidden because not all are shown. */
  hiddenCount: number;
}

export interface RankOptions {
  /** Address of the last successfully connected adapter (persisted), if any. */
  lastUsedAddress?: string | null;
  /** true = include the non-OBD ones (and the nameless ones) in `others`. */
  showAll: boolean;
}

/** Strongest signal first; RSSI tie → name and then address (stable order across renders). */
function compareBySignal(a: RankableDevice, b: RankableDevice): number {
  if (b.rssi !== a.rssi) {
    return b.rssi - a.rssi;
  }
  const nameA = a.name ?? '￿';
  const nameB = b.name ?? '￿';
  if (nameA !== nameB) {
    return nameA < nameB ? -1 : 1;
  }
  return a.address < b.address ? -1 : a.address > b.address ? 1 : 0;
}

function sameAddress(a: string, b: string | null | undefined): boolean {
  return !!b && a.toUpperCase() === b.toUpperCase();
}

export function rankScannedDevices<T extends RankableDevice>(
  devices: readonly T[],
  options: RankOptions
): RankedDeviceList<T> {
  const ranked = [...devices].sort(compareBySignal).map((device) => ({
    device,
    likelyObd: isLikelyObdAdapter(device),
    lastUsed: sameAddress(device.address, options.lastUsedAddress)
  }));

  const adapters = ranked.filter((entry) => entry.likelyObd || entry.lastUsed);
  const lastUsedIndex = adapters.findIndex((entry) => entry.lastUsed);
  if (lastUsedIndex > 0) {
    adapters.unshift(...adapters.splice(lastUsedIndex, 1));
  }

  const rest = ranked.filter((entry) => !entry.likelyObd && !entry.lastUsed);
  return {
    adapters,
    others: options.showAll ? rest : [],
    hiddenCount: options.showAll ? 0 : rest.length
  };
}

/**
 * Removes the entries not seen in the last `maxAgeMs` (devices that
 * stopped advertising during the scan). Those in `keepIds` (e.g. the
 * selected device, which stops advertising on connect) are kept;
 * so are those without `lastSeenAt` (no data to discard them).
 */
export function pruneStaleDevices<T extends RankableDevice>(
  devices: readonly T[],
  now: number,
  maxAgeMs: number,
  keepIds: readonly string[] = []
): T[] {
  return devices.filter(
    (device) =>
      keepIds.includes(device.id) || device.lastSeenAt === undefined || now - device.lastSeenAt <= maxAgeMs
  );
}
