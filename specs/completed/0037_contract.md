# Contrato de Arquitectura — SPEC 0037: Reconexión ELM327 robusta (resync/drenar)

**Arquitecto**: orquestador (Opus 4.8), context-pack cargado 2026-07-29.
**Bug** (hardware 2026-07-26): tras reconectar, `ELM327: unparseable hex response "OK >"`. Salida sobrante del ELM327 de la sesión previa (buffereada en el dispositivo/UART) llega como primer notify tras reconectar y **desalinea** el `writeAndRead` (write+read acoplados, un frame por operación). Cada comando lee la respuesta del anterior; el desfase llega hasta el primer `send` de datos (`10 03` de `openSession`), que lee un `"OK"` de un `ATSH` → `decodeElm327ToUds("OK")` lanza.

**Por qué un mero "re-send" NO basta** (análisis de Arquitecto): re-enviar el comando de datos al recibir "OK" consume el "OK" pero deja la respuesta REAL buffereada → perpetúa el shift al siguiente comando. El fix correcto es **drenar el frame sobrante** (no re-leer a ciegas). De ahí el diseño de dos frentes.

---

## §0. Grep de call-sites (regla §35/§36 — obligatorio)

Símbolos tocados y consumidores en `src/`:

1. **`BleBytePipe` (interfaz)** += `drain(quietMs, maxMs): Promise<void>`. Implementadores/mocks:
   - `infrastructure/ble/react_native_ble_byte_pipe.ts` (impl real) — **IMPLEMENTA `drain`**.
   - `infrastructure/ble/elm327_over_react_native.test.ts:20-25` `buildMockPipe()` — el mock es `{ open, close, isOpen, writeAndRead } as unknown as BleBytePipe`. `connect()`/`send()` ahora llaman `pipe.drain(...)` ⇒ **el mock DEBE añadir `drain: jest.fn().mockResolvedValue(undefined)`** o `connect()` peta (undefined no es función). (El cast `as unknown` oculta el error de tipo; el fallo sería runtime.)
2. **`Elm327ConnectorOptions` / `DEFAULT_ELM327_OPTIONS`** += `drainQuietMs`/`drainMaxMs`. Constructores de `Elm327DeviceConnector`:
   - `infrastructure/ble/vgate_stack.ts:31` `new Elm327DeviceConnector(pipe)` (usa DEFAULT) — sin cambios (campos con default).
   - `infrastructure/ble/elm327_over_react_native.test.ts:44,73` `new Elm327DeviceConnector(pipe)` (DEFAULT) — sin cambios de construcción; solo el mock pipe gana `drain`.
3. **`elm327_codec.ts`** += `isStatusEcho(text)`. Consumidor nuevo: `send()`. Tests: `elm327_codec.test.ts` (unit).
4. `services/connection_session.ts` / `hooks/useConnection.ts` — usan `createVgateStack`/`connector.connect`; NO tocan la firma; sin cambios (drain es interno al connect).

**Fuera de alcance**: `MapDidCodec`, `UDSHandler`, `raw_read_codec`, discovery — intactos. Cero deps nuevas. No cambia `ReactNativeBleBytePipeOptions` (los timings de drain viajan como args de `drain()`, desde las opciones del connector).

---

## §1. Diseño de dos frentes

### Frente A — drenar en `connect()` (RF1, raíz)
Tras `pipe.open(address)` y ANTES de la secuencia init, el connector drena la salida sobrante: `await this.pipe.drain(this.options.drainQuietMs, this.options.drainMaxMs)`. Así el primer `writeAndRead` real (ATZ) lee su PROPIA respuesta, sin shift.

### Frente B — backstop de resync en `send()` (RF3, acotado)
Si aun así un `send` de datos recibe un eco de estado AT puro (`"OK"`) en vez de hex, es un desync recuperable: **drena una vez** (limpia el frame extra buffereado) y **re-emite el comando UNA vez**. Si la 2ª respuesta sigue sin ser hex → `decodeElm327ToUds` lanza (acotado, sin bucle → CA3). NO aplica a `runAtCommand` (ahí "OK" es la respuesta normal).

### RF2 — cierre limpio
`ReactNativeBleBytePipe.close()` YA remueve suscripciones (notify+disconnect), cancela la conexión, limpia `pendingChunk` y resetea flags/refs (líneas 122-138); `disconnect()` del connector pone `connected=false`. **Ya es limpio** — RF2 = verificar + cubrir con el test de ciclo (CA2); `drain` usa `pendingChunk`, que `close()` ya limpia. Sin cambio de producción salvo que el test de ciclo revele una fuga.

---

## §2. `core/interfaces/ble_byte_pipe.ts` (MODIFICADO)
Añadir al interfaz:
```ts
/**
 * Descarta cualquier byte buffereado/entrante hasta que el canal quede en
 * silencio `quietMs` ms, o hasta `maxMs` ms totales (lo que ocurra antes).
 * Nunca lanza. No-op si no está abierto. Limpia salida sobrante del ELM327
 * al (re)conectar para evitar el desync de respuestas (SPEC 0037).
 */
drain(quietMs: number, maxMs: number): Promise<void>;
```

## §3. `infrastructure/ble/react_native_ble_byte_pipe.ts` (MODIFICADO)
Implementar `drain`:
```ts
async drain(quietMs: number, maxMs: number): Promise<void> {
  if (!this.openFlag) return;
  await new Promise<void>((resolve) => {
    let quiet: ReturnType<typeof setTimeout>;
    const finish = (): void => {
      clearTimeout(quiet);
      clearTimeout(hardCap);
      this.pendingChunk = undefined;
      resolve();
    };
    const hardCap = setTimeout(finish, maxMs);
    const armQuiet = (): void => { quiet = setTimeout(finish, quietMs); };
    this.pendingChunk = () => { clearTimeout(quiet); armQuiet(); }; // cada chunk descartado reinicia la ventana de silencio
    armQuiet();
  });
}
```
- Descarta chunks (no acumula, no resuelve con datos). Sin silencio inicial: resuelve tras `quietMs` sin chunks, o `maxMs` cap. Idempotente respecto a `writeAndRead` (usa el mismo slot `pendingChunk`, que queda limpio al terminar).

## §4. `infrastructure/ble/elm327_codec.ts` (MODIFICADO)
Añadir helper puro:
```ts
/**
 * True si `text` es un eco de estado AT desnudo ("OK") sin payload hex — una
 * línea de estado sobrante, no datos (SPEC 0037). Reutiliza el stripping de
 * prompt/ruido/espacios; NO trata tokens de error (esos ya los ve el codec).
 */
export function isStatusEcho(text: string): boolean {
  const promptIndex = text.toUpperCase().indexOf(ELM327_PROMPT);
  const body = (promptIndex >= 0 ? text.slice(0, promptIndex) : text)
    .toUpperCase().replace(/[\r\n \t]/g, '');
  return body === 'OK';
}
```
- Solo `"OK"` dispara resync (narrow, para no enmascarar errores reales — CA3). `"5003"`, `"7F2231"`, `""`, `"CAN ERROR"` → false.

## §5. `infrastructure/ble/elm327_device_connector.ts` (MODIFICADO)
- `Elm327ConnectorOptions` += `drainQuietMs: number; drainMaxMs: number;`. `DEFAULT_ELM327_OPTIONS` += `drainQuietMs: 60, drainMaxMs: 500`.
- Import `isStatusEcho` de `elm327_codec`.
- `connect()`:
```ts
async connect(address: string): Promise<void> {
  await this.pipe.open(address);
  await this.pipe.drain(this.options.drainQuietMs, this.options.drainMaxMs); // RF1: limpia sobrante de sesión previa
  for (const cmd of this.options.initSequence) {
    await this.runAtCommand(cmd);
  }
  await this.runAtCommand('ATSH' + this.options.header);
  this.connected = true;
}
```
- `send()` (RF3 backstop, acotado a 1 reintento):
```ts
async send(data: Buffer): Promise<Buffer> {
  if (!this.connected) {
    throw new ConnectionError('Elm327DeviceConnector.send() called before connect().');
  }
  const requestLine = Buffer.from(encodeUdsToElm327(data), 'ascii');
  let raw = await this.pipe.writeAndRead(requestLine);
  if (isStatusEcho(raw.toString('ascii'))) {
    await this.pipe.drain(this.options.drainQuietMs, this.options.drainMaxMs);
    raw = await this.pipe.writeAndRead(requestLine); // re-emite UNA vez
  }
  return decodeElm327ToUds(raw.toString('ascii')); // sigue no-hex -> lanza (CA3)
}
```
- `runAtCommand`, `disconnect`, `isConnected` SIN cambios.

## §6. Tests (Tests los escribe; Dev NO)

### `elm327_codec.test.ts` (AÑADIR unit de `isStatusEcho`)
- `"OK\r>"`→true; `"OK"`→true; `"5003\r>"`→false; `"7F 22 31\r>"`→false; `""`→false; `"CAN ERROR\r>"`→false; `"62 00 93 18\r>"`→false.

### `react_native_ble_byte_pipe.test.ts` (AÑADIR describe `drain()`)
Usa el harness `openedPipe()`/`emitNotify` + **fake timers** (como los tests de timeout de writeAndRead). Casos:
- **descarta y resuelve al quedar en silencio**: `open` → `emitNotify(Buffer.from('OK\r>'))` durante el drain → `advanceTimersByTime(quietMs)` → `drain()` resuelve; un `writeAndRead` posterior NO ve el "OK" (lee solo su propia respuesta emitida después).
- **cap `maxMs`**: chunks continuos (emitNotify repetido antes de cada quiet) → resuelve a `maxMs` sin colgar.
- **no-op si no abierto**: `drain()` sobre pipe sin abrir resuelve sin tocar nada.

### `elm327_over_react_native.test.ts` (ACTUALIZAR mock + AÑADIR casos)
- `buildMockPipe()` += `drain: jest.fn().mockResolvedValue(undefined)` (y devolverlo). Los 2 tests existentes siguen verdes (drain no consume `writeAndRead`; los índices `mock.calls[0..8]` no cambian).
- **CA1 (reconnect desync)**: mock `writeAndRead` devuelve secuencia limpia (init + `10 03`→`50 03` + read); `drain` mock resuelve. Assert: `connect()` + `openSession('extended')` (vía UDSHandler o el connector según el patrón del test existente) **NO lanza**, y `connect()` llamó a `pipe.drain` antes del primer `writeAndRead` de init (verificar orden con `mock.invocationCallOrder` o un contador).
- **RF3 (status-echo en send)**: primero `connect()` con 7 `writeAndRead` de init = `'OK\r>'` (calls 0-6); luego para `send`: call 7→`Buffer.from('OK\r>')`, call 8→`Buffer.from('50 03\r>')`. Assert `connector.send(Buffer.from([0x10,0x03]))` resuelve a `Buffer.from([0x50,0x03])`; hubo 2 `writeAndRead` DURANTE el send (calls 7 y 8, total 9); y `drain` se llamó 2 veces en total (1 en `connect` + 1 en el resync del send) — capturar el conteo de `drain` antes del `send` (=1) y comprobar que sube a 2 tras el `send`. NO asumir "drain llamado 1 vez" a secas (connect ya lo llama).
- **CA3 (no-hex persistente)**: `connect()` (7 OK) y luego `send`: call 7 y call 8 ambos `Buffer.from('OK\r>')`; assert `connector.send(Buffer.from([0x10,0x03]))` **rechaza** (Elm327Error unparseable) tras exactamente 2 `writeAndRead` durante el send (1 reintento, sin bucle).
- **CA2 (ciclo connect→disconnect→connect)**: sobre el mismo connector/mock pipe, `connect` → `disconnect` (assert `pipe.close` llamado, `isConnected()` false) → `connect` de nuevo funciona igual (drain llamado en ambos connects).

> Verificar el patrón exacto del test existente para invocar openSession/read (usa `UDSHandler` construido sobre el connector, o el connector directo). Reutilizar `buildMockPipe`.

## §7. CA → evidencia
- CA1 → test reconnect desync (`elm327_over_react_native.test.ts`).
- CA2 → test ciclo connect/disconnect/connect.
- CA3 → test no-hex persistente (2 writeAndRead, rechaza, sin bucle).
- CA4 → suite mobile completa verde (baseline 543) + `tsc --noEmit` EXIT 0.
- CA5 → **manual del usuario** (coche real): desconectar y reconectar al Vgate funciona sin reiniciar app/adaptador, con pop-up "Conexión correcta". NO marcar `[x]` sin esa verificación (§32).
