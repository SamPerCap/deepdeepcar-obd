/**
 * El logger vuelca su cola con un temporizador (`log_repository`, LOG_FLUSH_MS). Si un fichero de
 * test termina con logs encolados, ese temporizador dispararía SQLite después del teardown del
 * entorno ("import after the Jest environment has been torn down") o dentro de otro test. Al
 * cerrar cada fichero se cancela la cola: ningún efecto asíncrono sobrevive al fichero que lo creó.
 */
afterAll(() => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const repo = require('@/services/log_repository') as { resetLogQueueForTests?: () => void };
  repo.resetLogQueueForTests?.();
});
