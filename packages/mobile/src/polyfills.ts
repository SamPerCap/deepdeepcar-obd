import { Buffer as BufferPolyfill } from 'buffer';

/**
 * React Native / Hermes does NOT expose Node's global `Buffer`. The project's
 * protocol code (ELM327 codec, BLE pipe, UDS) uses `Buffer` at runtime,
 * and without this registration the first call to `Buffer.from()` on the device
 * throws "Property 'Buffer' doesn't exist" (tests do not detect it because Jest
 * runs on Node, which already ships Buffer). It is imported first in `index.js`,
 * before loading the app, so the global exists before any use.
 */
type GlobalWithBuffer = typeof globalThis & { Buffer?: typeof BufferPolyfill };

const globalScope = globalThis as GlobalWithBuffer;
if (!globalScope.Buffer) {
  globalScope.Buffer = BufferPolyfill;
}
