# SPEC 0045 — Parser ELM327 robusto: multi-frame, ruido BLE, reintentos y property tests

Estado: active (parcial: CA8 pendiente de verificación manual) · Esfuerzo estimado: M (1 día) · Depende de: 0044 (trazas como semillas), 0054 (logging)

## Contexto

`infrastructure/ble/elm327_codec.ts:decodeElm327ToUds` trata toda respuesta como **un solo frame**: quita espacios/CR y concatena. Una respuesta ISO-TP multi-línea (`014\r0:490201...\r1:...`) tiene `:` y falla con "unparseable hex"; dos ECU respondiendo se concatenan en un payload falso; bytes de control que mete un clon BLE rompen el parseo. No hay reintentos: un timeout aislado del Vgate se convierte en error para la UI. Lo necesitan 0046 (DTC en varias líneas, modo 09 VIN) y la prueba en caliente.

## Requisitos

- **RF1 Ruido**: se descartan bytes de control (salvo CR/LF), `SEARCHING...`, `BUS INIT...` y líneas vacías.
- **RF2 Multi-frame ISO-TP**: si la primera línea es una longitud de 3 hex (`014`) y las siguientes llevan índice `N:`, se concatenan los datos en orden y se recortan a la longitud. Faltan bytes → `Elm327Error('incomplete multi-frame …')`.
- **RF3 Varias ECU**: `splitElm327Responses(text): Buffer[]` devuelve una respuesta por línea/mensaje; `decodeElm327ToUds` devuelve la primera (con `ATSH 7E0` solo responde el motor). Los consumidores que necesiten todas (0046) usan `splitElm327Responses`.
- **RF4 Errores**: tokens ELM327 (`NO DATA`, `CAN ERROR`, `?`, …) → `Elm327Error` como hoy. Cualquier entrada arbitraria produce Buffer o `Elm327Error`, nunca otro tipo de excepción.
- **RF5 Reintentos**: `Elm327DeviceConnector.send` reintenta `maxRetries` veces (defecto 1) tras `TimeoutError` o respuesta no parseable (no tras `NO DATA` ni NRC `7F`), con `drain` previo. Cada reintento se loguea (`warn`, intento, motivo). Sigue dentro del mismo `enqueueTransportOp` del llamante (el reintento no libera el mutex).

## Criterios de aceptación

- [x] CA1 (fast-check) Cualquier payload 1-7 bytes, formateado con espacios/CR/`SEARCHING...`/control aleatorios, se decodifica igual.
- [x] CA2 (fast-check) Cualquier payload 7-80 bytes formateado como multi-frame ELM327 (con/sin espacios) se reensambla igual.
- [x] CA3 (fast-check) Cualquier string arbitrario → Buffer o `Elm327Error`.
- [x] CA4 Multi-frame truncado → `Elm327Error`.
- [x] CA5 Dos ECU (`4100BE3EB813\r4100983B8011\r>`) → `splitElm327Responses` devuelve 2; `decode` la primera.
- [x] CA6 Todos los rx de la traza demo 0044 se decodifican o lanzan `Elm327Error` (semillas).
- [x] CA7 Timeout + respuesta buena → `send` devuelve la buena tras 1 reintento y loguea; `NO DATA` no se reintenta; agotados los reintentos se relanza el último error.
- [ ] CA8 Prueba con el Vgate real y un clon — **verificación manual del usuario**.

## Archivos afectados

`infrastructure/ble/elm327_codec.ts`, `infrastructure/ble/elm327_device_connector.ts`, tests `elm327_codec.property.test.ts`, `elm327_device_connector.retry.test.ts`. Dependencia dev `fast-check`.

Prompt-score: Claridad 9 · Especificidad 9 · Contexto 9 · Accionabilidad 9 · Alcance 8 → **8.8/10 PASA**

## Notas de cierre (2026-11-28)

`splitElm327Responses` sustituye al strip+concatenar; el eco `OK` persistente tras el resync de 0037 pasa a ser error definitivo (no reintentable) para no multiplicar escrituras. El reintento ocurre dentro de `connector.send`, así que queda bajo el mismo `enqueueTransportOp` del llamante; peor caso de latencia: 2 × `writeTimeoutMs` (6 s). Sin verificar: comportamiento con clones ELM327 reales (CA8).
