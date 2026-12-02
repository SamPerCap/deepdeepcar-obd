import { Buffer as BufferPolyfill } from 'buffer';

/**
 * React Native / Hermes NO expone el global `Buffer` de Node. El código de
 * protocolo del proyecto (codec ELM327, pipe BLE, UDS) usa `Buffer` en runtime,
 * y sin este registro la primera llamada a `Buffer.from()` en el dispositivo
 * lanza "Property 'Buffer' doesn't exist" (los tests no lo detectan porque Jest
 * corre en Node, que ya trae Buffer). Se importa lo primero en `index.js`,
 * antes de cargar la app, para que el global exista antes de cualquier uso.
 */
type GlobalWithBuffer = typeof globalThis & { Buffer?: typeof BufferPolyfill };

const globalScope = globalThis as GlobalWithBuffer;
if (!globalScope.Buffer) {
  globalScope.Buffer = BufferPolyfill;
}
