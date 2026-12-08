import type { TripStatus } from '@/services/trip_logger';

/** SPEC 0078 RF3 — Spanish texts of the background trip notification. */
export const TRIP_NOTIFICATION_TITLE = 'DeepDeepCar · viaje en curso';
export const TRIP_NOTIFICATION_RECONNECTING = 'Reconectando el adaptador…';
export const TRIP_NOTIFICATION_STARTING = 'Registrando el viaje…';

/**
 * Dot thousands separator (3.412). Not Intl: es-ES only groups from 5 digits and Hermes' Intl
 * support varies by build.
 */
function grouped(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Notification text for a running trip: «<min> min · <samples> lecturas · <rate> lect/s».
 * `rate` is the signals/s (`sps`), else the requests/s (`rps`), else «—». Without a session the
 * text says the adapter is reconnecting. Pure.
 */
export function tripNotificationText(status: TripStatus | null, hasSession: boolean, now: number): string {
  if (!hasSession) return TRIP_NOTIFICATION_RECONNECTING;
  if (!status || status.startedAt === null) return TRIP_NOTIFICATION_STARTING;
  const minutes = Math.max(0, Math.floor((now - status.startedAt) / 60_000));
  const rate = status.sps ?? status.rps;
  const rateText = rate === null || rate === undefined || !Number.isFinite(rate) ? '—' : String(Math.round(rate));
  return `${minutes} min · ${grouped(status.samples)} lecturas · ${rateText} lect/s`;
}
