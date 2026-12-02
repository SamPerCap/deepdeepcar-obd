# SPEC 0046 — Lectura de averías: modos 03/07, freeze frame (02) y catálogo DTC propio

Estado: active (parcial: CA7 pendiente de verificación manual) · Esfuerzo estimado: M (1 día) · Depende de: 0045

## Objetivo

Leer los DTC confirmados (03) y pendientes (07) del motor, el freeze frame 0 (modo 02) y explicarlos en español con un catálogo offline **redactado por nosotros**, con gravedad orientativa y descargo. Solo lectura: nunca modo 04.

## Requisitos

- **RF1** `core/value_objects/dtc.ts`: `decodeDtcBytes`/`encodeDtc` (J2012: 2 bits sistema P/C/B/U, 2 bits primer dígito, 3 nibbles), `parseDtcResponses` (CAN con byte de cuenta = longitud par; legacy sin cuenta = impar; descarta `0000`, deduplica), `parseFreezeFrameDtc`, `parseFreezeFrameData`.
- **RF2** `infrastructure/dtc_catalog.json` + `dtc_catalog_loader.ts:describeDtc` (zod): ≥60 códigos genéricos frecuentes con descripción propia y gravedad `low|medium|high`; resto → texto genérico por sistema/subsistema y gravedad `unknown`. Los P1xxx de fabricante no se describen (textos propietarios).
- **RF3** `application/services/dtc_service.ts:readDtcReport(requester)`: 03 → 07 → (si hay DTC) 02 PID 02 + PIDs de freeze frame. `NO DATA` = sin códigos; otro error de un modo se reporta en `errors` y no aborta. Lista blanca de modos de solo lectura (01/02/03/07/09/0A): cualquier otro lanza.
- **RF4** `Elm327DeviceConnector.sendAll` (varias ECU/líneas, mismos reintentos) y `services/sensor_reader.ts:withTransport` (punto único dentro del mutex, deuda P2 de ARCHITECTURE_REVIEW).
- **RF5** Pantalla `screens/HealthScreen.tsx` (menú "Salud del coche") con sección DTC, freeze frame decodificado por el catálogo de PIDs (`decodePidData`) y descargo.
- **RF6** Logging: informe (códigos stored/pending, DTC del freeze frame, nº de errores) y cada fallo de modo con contexto.

## Criterios de aceptación

- [x] CA1 Round-trip `encodeDtc(decodeDtcBytes(a,b)) = [a,b]` para todo par (fast-check); ejemplos P0301/C0123/U0100/P1234.
- [x] CA2 CAN multi-ECU con dedup; legacy con relleno; `43 00` → vacío; SID inesperado lanza.
- [x] CA3 Catálogo valida con zod (≥60); fallback por subsistema y fabricante.
- [x] CA4 `readDtcReport`: stored+pending sin duplicar, freeze frame, ninguna petición empieza por `04`.
- [x] CA5 Sin DTC no pide freeze frame; NO DATA no es error; un modo con CAN ERROR queda en `errors`.
- [x] CA6 Pantalla: desconectado deshabilita; muestra DTC, freeze frame y descargo.
- [ ] CA7 Lectura en el Ibiza real (con y sin avería) — **verificación manual del usuario**.

## Archivos afectados

`core/value_objects/dtc.ts`, `infrastructure/dtc_catalog.json`, `infrastructure/dtc_catalog_loader.ts`, `application/services/dtc_service.ts`, `infrastructure/ble/elm327_device_connector.ts`, `services/sensor_reader.ts`, `screens/HealthScreen.tsx`, `components/HealthSection.tsx`, `lib/health_view.ts`, `components/AppHeader.tsx`, `navigation/{types.ts,RootNavigator.tsx}`, `screens/{HomeScreen,SettingsScreen,LogsScreen}.tsx`.

Prompt-score: Claridad 9 · Especificidad 9 · Contexto 8 · Accionabilidad 9 · Alcance 8 → **8.6/10 PASA**

## Notas de cierre (2026-11-28)

`readDtcReport` corre entero dentro de un `withTransport` (hasta 12 peticiones): las lecturas en vivo esperan, a cambio de un informe coherente. La gravedad es criterio propio y va con descargo. Sin verificar en coche: respuesta real del EA211 a 07 y al freeze frame.
