import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { logInfo } from '@/lib/logger';
import { anonymizeValue } from '@/lib/log_anonymizer';
import { encodeTripFile, type TripFile } from '@/lib/trip_format';
import { collectBundleContext } from '@/services/bundle_context';
import { sqliteTripStore, type TripStore } from '@/services/trip_repository';

/**
 * SPEC 0069 RF5/RF6 — the stored trip as a `ddc-trip` v1 file. Context = bundle v3 context
 * (device, settings, catalog counts, discovery summary), anonymised like the bundle.
 * @throws if the trip does not exist.
 */
export async function buildTripExport(tripId: number, store: TripStore = sqliteTripStore, context?: unknown): Promise<TripFile> {
  const trip = await store.loadTrip(tripId);
  if (!trip) throw new Error(`Viaje ${tripId} no encontrado.`);
  const ctx = context === undefined ? await collectBundleContext() : context;
  const meta = trip.meta.endedAt === null && trip.summary.endedAt !== null
    ? { ...trip.meta, endReason: trip.summary.endReason } // closed as interrupted: duration = last sample
    : trip.meta;
  return encodeTripFile(meta, trip.chunks, tripId, anonymizeValue(ctx));
}

const EXPORT_DIR = `${FileSystem.cacheDirectory}trips/`;

/** Writes `ddc-trip-<id>.json` and opens the share sheet. */
export async function exportTrip(tripId: number): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing not available on this device');
  const json = JSON.stringify(await buildTripExport(tripId));
  await FileSystem.deleteAsync(EXPORT_DIR, { idempotent: true }).catch(() => undefined);
  await FileSystem.makeDirectoryAsync(EXPORT_DIR, { intermediates: true });
  const uri = `${EXPORT_DIR}ddc-trip-${tripId}.json`;
  await FileSystem.writeAsStringAsync(uri, json);
  logInfo('trip_export', 'trip written', { tripId, bytes: json.length });
  await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: 'Exportar viaje' });
}

/** Logs screen: exports the most recent stored trip. @throws when there is none. */
export async function exportLatestTrip(store: TripStore = sqliteTripStore): Promise<void> {
  const [latest] = await store.listTrips();
  if (!latest) throw new Error('No hay viajes registrados.');
  await exportTrip(latest.id);
}
