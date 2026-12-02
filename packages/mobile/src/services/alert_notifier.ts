import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { FiredAlert } from '@/application/services/alert_engine';
import { errorMeta } from '@/lib/error_meta';
import { logInfo, logWarn } from '@/lib/logger';

const CHANNEL_ID = 'live-alerts';
let ready: Promise<boolean> | null = null;

/** Asks for permission (Android 13+ POST_NOTIFICATIONS) and creates the channel once. Resilient: false if it cannot. */
export function ensureAlertNotifications(): Promise<boolean> {
  ready ??= (async () => {
    try {
      Notifications.setNotificationHandler({
        handleNotification: async () => ({ shouldShowAlert: true, shouldPlaySound: true, shouldSetBadge: false })
      });
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
          name: 'Alertas del coche',
          importance: Notifications.AndroidImportance.HIGH
        });
      }
      const current = await Notifications.getPermissionsAsync();
      const granted = current.granted || (await Notifications.requestPermissionsAsync()).granted;
      logInfo('alert_notifier', 'notification permission', { granted });
      return granted;
    } catch (error) {
      logWarn('alert_notifier', 'notifications unavailable', errorMeta(error));
      ready = null; // retry on the next alert
      return false;
    }
  })();
  return ready;
}

/** SPEC 0050 — shows the alert as an immediate local notification. Never throws. */
export async function notifyAlert(alert: FiredAlert): Promise<void> {
  logInfo('alert_notifier', `alert ${alert.id}`, { level: alert.level, measured: alert.measured, threshold: alert.threshold });
  if (!(await ensureAlertNotifications())) return;
  try {
    await Notifications.scheduleNotificationAsync({
      content: { title: alert.title, body: alert.body, data: { alertId: alert.id } },
      trigger: Platform.OS === 'android' ? { channelId: CHANNEL_ID } : null
    });
  } catch (error) {
    logWarn('alert_notifier', 'schedule failed', { alertId: alert.id, ...errorMeta(error) });
  }
}
