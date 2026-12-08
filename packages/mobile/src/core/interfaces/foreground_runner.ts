/**
 * SPEC 0078 — port of the Android foreground service that keeps JS timers and the process alive
 * while a trip is logged with the app in the background or the screen off. The production adapter
 * is `infrastructure/foreground/background_actions_runner.ts`; tests inject a fake.
 */
export interface ForegroundRunnerOptions {
  /** Notification title (Spanish, user-facing). */
  readonly title: string;
  /** Notification text (Spanish, user-facing). */
  readonly text: string;
}

export interface ForegroundRunner {
  /**
   * Starts the service and runs `task` as its Headless JS task; the service lives until the task
   * settles or `stop` is called. Rejects if the service cannot start.
   */
  start(options: ForegroundRunnerOptions, task: () => Promise<void>): Promise<void>;
  /** Replaces the notification text; no-op when the service is not running. */
  update(text: string): Promise<void>;
  /** Stops the service; no-op when it is not running. */
  stop(): Promise<void>;
  isRunning(): boolean;
}
