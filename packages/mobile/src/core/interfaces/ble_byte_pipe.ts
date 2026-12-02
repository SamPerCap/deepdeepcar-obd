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
  /** raw ELM327 wire bytes incl trailing '>'. Optional `timeoutMs` replaces the default timeout (slow ATZ, Audit P1-3). */
  writeAndRead(data: Buffer, timeoutMs?: number): Promise<Buffer>;
  /**
   * Audit C2: notifies when the link drops WITHOUT close() being asked for (BLE cut,
   * adapter unplugged). Returns the function to unsubscribe. Optional:
   * pipes without a physical link (replay) do not implement it.
   */
  onDisconnected?(listener: (error: Error) => void): () => void;
  /**
   * Discards any buffered/incoming byte until the channel stays
   * silent for `quietMs` ms, or until `maxMs` ms in total (whichever comes first).
   * Never throws. No-op if not open. Clears leftover ELM327 output
   * on (re)connect to avoid response desync (SPEC 0037).
   */
  drain(quietMs: number, maxMs: number): Promise<void>;
}
