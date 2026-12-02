# Contrato de Arquitectura — SPEC 0036: Descubrimiento lee DIDs en crudo (UDS 0x22), sin el codec semántico

**Arquitecto**: orquestador (Opus 4.8), context-pack cargado 2026-07-29.
**Bug**: `UdsDidScanner.probe()` lee cada DID vía `handler.readDataByIdentifier('IDE####')` → `MapDidCodec` solo mapea 3 DIDs → `UnknownDidError` en el DID `0x0000` → el `catch` (solo `UDSNegativeResponseError`/`TimeoutError`) lo re-lanza → aborta TODO el descubrimiento. Fix: leer en crudo con `raw_read_codec` (0033) sobre el connector, igual que `ObdPidScanner`.

---

## §0. Grep de call-sites (regla §35/§36/§44 — obligatorio)

Símbolo tocado: **constructor de `UdsDidScanner`** (pasa de `IProtocolHandler` a `IDeviceConnector`). Consumidores en `src/`:

1. `services/discovery_runner.ts:50` — `new UdsDidScanner(withQueuedTransport(session.handler, 'readDataByIdentifier'))`. **SE MODIFICA** → `new UdsDidScanner(withQueuedTransport(session.connector, 'send'))`.
2. `services/discovery_runner.test.ts:45` — `expect(MockedUdsDidScanner).toHaveBeenCalledWith(fakeSession.handler)`. **SE ACTUALIZA** → `fakeSession.connector`. (El Proxy de `withQueuedTransport` es transparente a la igualdad de Jest — `fakeSession.connector = { id: 'connector' }` casa igual que hoy casa `handler`.) Comentario de cabecera del test (líneas 5-6) menciona `UdsDidScanner(session.handler)` → actualizar a `session.connector` por coherencia.
3. `application/services/code_discovery_service.ts:38` — recibe `IUdsDidScanner` (llama `scanRange`). **NO cambia** (el constructor no está en la interfaz; `scanRange` intacto).
4. `application/services/code_discovery_service.test.ts` — mockea `IUdsDidScanner` por `scanRange`. **NO cambia**.
5. **`core/interfaces/uds_did_scanner.ts`** — la interfaz declara SOLO `scanRange(start,end,opts)`, no el constructor. **NO cambia** (la SPEC lo listaba como "posible ajuste"; no hace falta).

**Divergencia Archivos Afectados vs. árbol real (regla §6)**: la SPEC (línea 43) asume un `uds_did_scanner.test.ts` preexistente "a actualizar". **NO EXISTE** — el scanner se portó a mobile (SPEC 0028) sin su test unitario; hoy solo lo cubre indirectamente `code_discovery_service.test.ts` con un mock de la interfaz. ⇒ Tests **CREA** `packages/mobile/src/infrastructure/uds_did_scanner.test.ts` nuevo (cobertura neta del comportamiento arreglado), no lo "actualiza".

**Mutex (§44)**: tras el cambio, tanto `ObdPidScanner` como `UdsDidScanner` reciben `withQueuedTransport(session.connector, 'send')` — dos Proxies distintos sobre el MISMO connector, ambos enrutando `send` por el `enqueueTransportOp` compartido (module-level `queueTail` de `sensor_reader`). Serialización global preservada; ningún scanner bypasea la cola.

---

## §1. Decisión de Arquitecto — taxonomía de errores del `probe` (extiende RF3, fundamentada en CA5)

**Contexto**: RF3/CA2 enumeran SUPPORTED / `7F`→NRC / timeout→INCONCLUSIVE. Pero en hardware real, un DID **no soportado** frecuentemente devuelve **NO DATA** (el ECU no responde), que `decodeElm327ToUds` convierte en **`Elm327Error`** (`elm327_codec.ts:19`), NO en `UDSNegativeResponseError` ni `TimeoutError`. Con el `catch` actual, ese `Elm327Error` se re-lanzaría → el descubrimiento **abortaría igual** — reintroduciendo el bug por otra vía y violando **CA5** ("recorre el rango sin abortar").

**Decisión (COMMIT)**: el `catch` de `probe()` clasifica **`Elm327Error` → `INCONCLUSIVE`** (junto a `TimeoutError`). Justificación: (1) NO DATA = "el ECU no contestó a este DID" = resultado normal barriendo DIDs arbitrarios, semánticamente INCONCLUSIVE (distinto de `NOT_SUPPORTED`, que es el `7F 22 31` explícito). (2) CA5 exige no abortar; el barrido es best-effort. **Tradeoff documentado**: `Elm327Error` es una sola clase (NO DATA, CAN ERROR, UNABLE TO CONNECT, unparseable hex… solo se distinguen por mensaje), así que un fallo de transporte persistente durante el barrido produciría un resultado "todo INCONCLUSIVE" en vez de un error duro — aceptable para una feature de descubrimiento (señal clara de que algo va mal, sin crash), y la salud de conexión se vigila en otra capa. El desync de reconexión (`"OK"`/unparseable) es dominio de **SPEC 0037**, no de esta.

**Fuera de alcance deliberado**: un `ProtocolError` "puro" de `parseUdsReadResponse` (eco malformado `0x62`/DID incorrecto) NO se captura aquí — es un desync de protocolo (territorio 0037), no un "DID no soportado". Se re-lanza como hoy.

---

## §2. `infrastructure/uds_did_scanner.ts` (MODIFICADO)

### Imports
- Quitar `IProtocolHandler`. Añadir:
  - `import { IDeviceConnector } from '@/core/interfaces/device_connector';`
  - `import { buildUdsReadRequest, parseUdsReadResponse } from '@/infrastructure/raw_read_codec';`
  - `import { Elm327Error } from '@/infrastructure/ble/elm327_errors';`
- Conservar `UDSNegativeResponseError`, `TimeoutError`, tipos de interfaz, `DiscoveredCode`, constantes NRC.

### Constructor
```ts
constructor(private readonly connector: IDeviceConnector) {}
```

### `probe(n, ecu)` — lectura raw
```ts
private async probe(n: number, ecu: string): Promise<DiscoveredCode> {
  const hex4 = n.toString(16).toUpperCase().padStart(4, '0');
  const hi = (n >> 8) & 0xff;
  const lo = n & 0xff;
  try {
    const resp = await this.connector.send(buildUdsReadRequest(hi, lo));
    const data = parseUdsReadResponse(resp, hi, lo); // eco 0x62+DID validado; 0x7F -> UDSNegativeResponseError
    return DiscoveredCode.create({
      kind: 'DID', id: hex4, ecuAddress: ecu, status: 'SUPPORTED',
      payloadLength: data.length, sampleBytes: [...data]
    });
  } catch (e) {
    if (e instanceof UDSNegativeResponseError) return this.classifyNrc(hex4, ecu, e.errorCode);
    if (e instanceof TimeoutError || e instanceof Elm327Error) {
      return DiscoveredCode.create({ kind: 'DID', id: hex4, ecuAddress: ecu, status: 'INCONCLUSIVE' });
    }
    throw e; // ProtocolError de eco malformado (desync, 0037) propaga
  }
}
```
- `classifyNrc`, `scanRange`, `emitProgress`, `sleep` **sin cambios**. `id` sigue siendo `hex4` sin prefijo (RF5). `ecu` sigue como metadato (el targeting ECU va por ATSH en el connector, no en `22 hi lo`).
- Actualizar el docblock de la clase (líneas 15-29): ya no formatea `IDE####` ni pasa por `MapDidCodec`; lee `22 hi lo` en crudo sobre el connector (mismo patrón que `ObdPidScanner`); NO DATA/`Elm327Error` → INCONCLUSIVE (ver §1). Borrar la nota "Real-hardware gap deferred to RF-HW" (ya resuelto).

## §3. `services/discovery_runner.ts` (MODIFICADO)
Línea 50:
```ts
new UdsDidScanner(withQueuedTransport(session.connector, 'send')),
```
(`withQueuedTransport` y todo lo demás intactos.)

## §4. Tests

### `infrastructure/uds_did_scanner.test.ts` (NUEVO — Tests lo crea)
Mock: un `IDeviceConnector` con `send: jest.fn()`. Doble mínimo; el scanner solo usa `send`. Casos (cubren CA1/CA2/CA3):
| Caso | Setup del mock `send` | Aserción |
|---|---|---|
| **CA1** no aborta + un code por DID | `send` resuelve `Buffer.from([0x62, hi, lo, 0x18])` para cualquier DID | `scanRange(0x0000, 0x0005, {delayMs:0})` devuelve 6 `DiscoveredCode`, **no lanza `UnknownDidError`** |
| **CA3** bytes de petición exactos | idem | tras un `scanRange(0x0093,0x0093,...)`, `send` fue llamado con `Buffer.from([0x22, 0x00, 0x93])` (verificar `mock.calls[0][0]`) |
| **CA2 SUPPORTED** | `send`→`Buffer.from([0x62,0x00,0x93,0x18])` | code `{status:'SUPPORTED', payloadLength:1, sampleBytes:[0x18]}` |
| **CA2 NOT_SUPPORTED** | `send`→`Buffer.from([0x7F,0x22,0x31])` | `{status:'NOT_SUPPORTED'}` |
| **CA2 LOCKED** | `send`→`Buffer.from([0x7F,0x22,0x33])` | `{status:'LOCKED', nrc:0x33}` |
| **CA2 NEGATIVE** | `send`→`Buffer.from([0x7F,0x22,0x78])` | `{status:'NEGATIVE', nrc:0x78}` |
| **CA2 INCONCLUSIVE (timeout)** | `send` rechaza `new TimeoutError(...)` | `{status:'INCONCLUSIVE'}` |
| **INCONCLUSIVE (NO DATA / Elm327Error) — §1** | `send` rechaza `new Elm327Error('ELM327: NO DATA (no response from ECU)')` | `{status:'INCONCLUSIVE'}`, y el barrido **continúa** (no aborta) |
| **abort cooperativo** (conservar intención del scanner) | `signal.aborted` a mitad | devuelve codes-hasta-ahora, no lanza |
> Verificar la firma real de `TimeoutError` (`core/exceptions/timeout_error.ts`) y de `DiscoveredCode.create` antes de fijar los literales. `UDSNegativeResponseError(service, nrc)`: el `errorCode` es el 2º arg (NRC).

### `services/discovery_runner.test.ts` (ACTUALIZADO)
- Línea 45: `toHaveBeenCalledWith(fakeSession.handler)` → `fakeSession.connector`.
- Docblock líneas 5-6: `UdsDidScanner(session.handler)` → `session.connector`.
- Título del `it` (línea 39): `UdsDidScanner(handler)` → `UdsDidScanner(connector)`.
- El resto (automocks, discover, onProgress) intacto.

## §5. RNF y límites
- Cero deps nuevas. No se toca `MapDidCodec`/`did_codec.ts` ni `readDataByIdentifier` (siguen sirviendo lecturas semánticas VAG). No cambia el esquema SQLite ni la forma de `DiscoveredCode`. `IDeviceConnector.send(Buffer): Promise<Buffer>` ya usado por `ObdPidScanner` (mismo contrato).

## §6. CA → evidencia
- CA1/CA2/CA3 → `uds_did_scanner.test.ts` nuevo (tabla §4).
- CA4 → suite mobile completa verde (baseline 534) + `discovery_runner.test.ts` actualizado + `tsc --noEmit` limpio.
- CA5 → **manual del usuario** (coche real): "Iniciar descubrimiento" recorre el rango sin abortar. NO marcar `[x]` sin esa verificación (§32).
