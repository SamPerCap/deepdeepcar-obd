/**
 * Pure BLE wire transport abstraction (SPEC 0011).
 * Write a request frame of raw bytes and await response bytes accumulated up
 * to (and INCLUDING) the ELM327 prompt terminator '>' (0x3E). Knows nothing
 * about ELM327 text, AT commands, UDS, or hex (SRP/DIP). Concrete noble impl
 * is deferred; interface exists now so the connector depends on the
 * abstraction and tests inject a mock.
 */
export interface BleBytePipe {
  open(address: string): Promise<void>;
  close(): Promise<void>; // idempotent
  isOpen(): boolean;
  /** raw ELM327 wire bytes incl trailing '>'. `timeoutMs` opcional sustituye al timeout por defecto (ATZ lento, P1-3). */
  writeAndRead(data: Buffer, timeoutMs?: number): Promise<Buffer>;
  /**
   * Auditoría C2: avisa cuando el enlace se cae SIN que lo pida close() (corte BLE,
   * adaptador desenchufado). Devuelve la función para darse de baja. Opcional:
   * los pipes sin enlace físico (replay) no lo implementan.
   */
  onDisconnected?(listener: (error: Error) => void): () => void;
  /**
   * Descarta cualquier byte buffereado/entrante hasta que el canal quede en
   * silencio `quietMs` ms, o hasta `maxMs` ms totales (lo que ocurra antes).
   * Nunca lanza. No-op si no está abierto. Limpia salida sobrante del ELM327
   * al (re)conectar para evitar el desync de respuestas (SPEC 0037).
   */
  drain(quietMs: number, maxMs: number): Promise<void>;
}
