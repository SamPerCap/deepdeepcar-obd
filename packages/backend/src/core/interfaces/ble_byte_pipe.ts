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
  writeAndRead(data: Buffer): Promise<Buffer>; // raw ELM327 wire bytes incl trailing '>'
}
