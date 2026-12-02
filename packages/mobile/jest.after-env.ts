/**
 * The logger flushes its queue with a timer (`log_repository`, LOG_FLUSH_MS). If a test
 * file ends with queued logs, that timer would fire SQLite after the environment teardown
 * ("import after the Jest environment has been torn down") or inside another test. When
 * each file closes the queue is cancelled: no async effect outlives the file that created it.
 */
afterAll(() => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const repo = require('@/services/log_repository') as { resetLogQueueForTests?: () => void };
  repo.resetLogQueueForTests?.();
});
