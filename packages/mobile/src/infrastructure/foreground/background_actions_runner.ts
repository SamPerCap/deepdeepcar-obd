import BackgroundService from 'react-native-background-actions';
import type { ForegroundRunner, ForegroundRunnerOptions } from '@/core/interfaces/foreground_runner';
import { colors } from '@/theme/tokens';

/**
 * SPEC 0078 — `ForegroundRunner` over react-native-background-actions (the only importer of the
 * library). Its `RNBackgroundActionsTask` is a `HeadlessJsTaskService`: while the task runs, JS
 * timers keep firing in the background and RN holds a partial wake lock. The manifest entry
 * (`foregroundServiceType="connectedDevice"`) comes from `plugins/with_android_permissions.js`.
 */
export const TRIP_TASK_NAME = 'ddc-trip';

/** The library only stops the service when the task fulfils: the task given to it never rejects. */
export function nonRejecting(task: () => Promise<void>): () => Promise<void> {
  return async () => {
    try {
      await task();
    } catch {
      // The caller owns the error; the service just has to end.
    }
  };
}

export const backgroundActionsRunner: ForegroundRunner = {
  async start(options: ForegroundRunnerOptions, task: () => Promise<void>): Promise<void> {
    await BackgroundService.start(nonRejecting(task), {
      taskName: TRIP_TASK_NAME,
      taskTitle: options.title,
      taskDesc: options.text,
      taskIcon: { name: 'ic_launcher', type: 'mipmap' },
      color: colors.accent
    });
  },
  async update(text: string): Promise<void> {
    if (!BackgroundService.isRunning()) return;
    await BackgroundService.updateNotification({ taskDesc: text });
  },
  async stop(): Promise<void> {
    if (!BackgroundService.isRunning()) return;
    await BackgroundService.stop();
  },
  isRunning(): boolean {
    return BackgroundService.isRunning();
  }
};
