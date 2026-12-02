/**
 * Clasificación y orden de la lista de escaneo BLE (pantalla Dispositivos).
 *
 * En un escaneo real aparecen ~20 dispositivos (televisores, pulseras, la
 * mayoría "sin nombre") y el usuario no sabe cuál es su adaptador. Aquí se
 * decide, de forma pura y testeable, qué entradas son "probable adaptador OBD"
 * (por nombre anunciado o por UUID de servicio típico de ELM327 BLE), cuál es
 * el último adaptador usado y qué se oculta por defecto.
 */

/** Entrada mínima que necesita la clasificación (compatible con `ScannedDevice`). */
export interface RankableDevice {
  id: string;
  address: string;
  name: string | null;
  rssi: number;
  /** UUIDs de servicio anunciados; ausente si el escaneo no los expone. */
  serviceUUIDs?: string[] | null;
  /** epoch ms de la última vez que se vio en el escaneo en curso. */
  lastSeenAt?: number;
}

/**
 * Fragmentos de nombre de adaptadores OBD BLE conocidos (minúsculas, sin
 * separadores). El Vgate iCar Pro BLE anuncia `IOS-Vlink`.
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
 * UUIDs cortos de servicio GATT típicos de los ELM327 BLE (FFF0/FFE0 de los
 * módulos serie BLE genéricos, 18F0 del Vgate/OBDLink).
 */
export const OBD_SERVICE_UUIDS: readonly string[] = ['fff0', 'ffe0', '18f0'];

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** UUID corto (16 bits) en minúsculas: acepta `FFF0` o `0000fff0-0000-1000-8000-00805f9b34fb`. */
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
  /** Adaptadores OBD probables (y el último usado), primero el último usado y luego por señal. */
  adapters: RankedDevice<T>[];
  /** El resto, por señal; vacío si `showAll` es false. */
  others: RankedDevice<T>[];
  /** Cuántos dispositivos quedan ocultos por no mostrar todos. */
  hiddenCount: number;
}

export interface RankOptions {
  /** Dirección del último adaptador conectado con éxito (persistido), si existe. */
  lastUsedAddress?: string | null;
  /** true = incluir los no-OBD (y los sin nombre) en `others`. */
  showAll: boolean;
}

/** Señal más fuerte primero; empate de RSSI → nombre y luego dirección (orden estable entre renders). */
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
 * Quita las entradas no vistas en los últimos `maxAgeMs` (dispositivos que
 * dejaron de anunciarse durante el escaneo). Las de `keepIds` (p. ej. el
 * dispositivo seleccionado, que deja de anunciarse al conectarse) se conservan;
 * las que no tienen `lastSeenAt` también (no hay dato para descartarlas).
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
