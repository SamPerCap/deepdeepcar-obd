# SPEC 0044 — Grabación de sesiones y modo replay

**Estado:** active (parcial: CA1-CA7 hechas; CA8-CA9 pendientes de verificación manual) · **Esfuerzo estimado:** M (1-1,5 días) · **Roadmap:** `specs/PRODUCT_ROADMAP_V2.md` #1

## Objetivo

Grabar todo el tráfico ELM327 de una sesión real (bytes enviados y recibidos, con marca de tiempo) para:
1. reproducirlo después sin coche ni adaptador (demo, desarrollo y tests de 0045-0052);
2. recopilar respuestas reales de ECU con las que mejorar el discovery y el catálogo.

## Diseño

Punto de enganche único: el puerto `core/interfaces/ble_byte_pipe.ts:BleBytePipe`. Todo lo de encima (connector, UDS, discovery, lecturas) no cambia.

- `infrastructure/recording/recording_byte_pipe.ts:RecordingBleBytePipe` — decorador de `BleBytePipe`. En `writeAndRead` registra `{seq, tMs (relativo al open), dir: 'tx'|'rx', hex}`; también `open`/`close`/`drain`. Si el sink falla, se loguea y **no** rompe la lectura.
- `infrastructure/recording/replay_byte_pipe.ts:ReplayBleBytePipe` — implementa `BleBytePipe` a partir de una traza. Para cada `tx` (normalizado: mayúsculas, sin espacios ni `\r`) devuelve el siguiente `rx` grabado tras ese mismo `tx`, en ciclo. Un `tx` nunca visto devuelve `NO DATA\r\r>`. Opción `realtime` respeta los `tMs` grabados (por defecto, retardo fijo de 20 ms).
- `core/value_objects/session_trace.ts:SessionTrace` + schema zod — formato JSONL: primera línea cabecera `{format: 'ddc-trace', version: 1, startedAt, appVersion, adapter, note}`, una línea por frame.
- `services/session_recording_repository.ts` — tablas `recording_sessions` y `recording_frames` en `db/schema.ts` (subir `SCHEMA_VERSION`). Retención: máximo 20 sesiones; la purga se ejecuta en `establishSession` al iniciar una grabación (call-site fijado, §36).
- `infrastructure/ble/vgate_stack.ts:createVgateStack` acepta un `pipeFactory` opcional; `establishSession` elige `Recording(Real)`, `Real` o `Replay` según el ajuste.
- `lib/trace_anonymizer.ts:anonymizeTrace` — al exportar: enmascara el VIN (respuestas a `0902`, y DID UDS `F190`), elimina `startedAt` absoluto (deja solo `tMs` relativos) y el nombre/MAC del adaptador.
- UI en `screens/SettingsScreen.tsx`: interruptor «Grabar sesiones», lista de grabaciones (fecha, duración, nº de frames), «Exportar (anonimizada)» vía `expo-file-system` + `expo-sharing`, «Borrar», y selector «Modo demo» que conecta en replay con una traza.
- Traza de demo empaquetada `assets/traces/demo_gasolina.jsonl`: **sintética**, generada por script a partir de respuestas válidas del catálogo, sin VIN real.

## Criterios de aceptación

- [x] CA1 `RecordingBleBytePipe` registra tx/rx en orden con `seq` creciente y no altera los bytes devueltos (test).
- [x] CA2 Un fallo del sink no rompe `writeAndRead` (test).
- [x] CA3 `ReplayBleBytePipe` reproduce una traza: discovery completo + 10 lecturas de modo 01 dan los mismos valores que en la grabación (test de integración con la pila real connector+UDS sobre el pipe de replay).
- [x] CA4 `tx` desconocido → `NO DATA` y prompt `>` (test).
- [x] CA5 La traza exportada no contiene el VIN, la fecha absoluta ni la MAC (test con una traza que sí los contiene).
- [x] CA6 El schema zod rechaza trazas malformadas o de versión desconocida (test).
- [x] CA7 La purga deja como máximo 20 sesiones y se llama desde `establishSession` (test).
- [ ] CA8 «Modo demo» abre la app, conecta y muestra telemetría sin adaptador — **verificación manual del usuario** (APK en el móvil).
- [ ] CA9 Grabación de un trayecto real con el Vgate, exportada y reimportada como replay — **verificación manual del usuario**.

## Archivos afectados

Nuevos: `infrastructure/recording/{recording_byte_pipe,replay_byte_pipe}.ts`, `core/value_objects/session_trace.ts`, `services/session_recording_repository.ts`, `lib/trace_anonymizer.ts`, `assets/traces/demo_gasolina.jsonl`, script generador en `packages/mobile/scripts/`.
Modificados: `infrastructure/ble/vgate_stack.ts`, `services/connection_session.ts`, `db/schema.ts`, `db/database.ts`, `screens/SettingsScreen.tsx`, `package.json` (`expo-file-system`, `expo-sharing` en versiones de SDK 49).

## Riesgos y dudas

- **Formato propio, no el de ELM327-emulator**: este usa escenarios Python. Hacerlo compatible es sobreingeniería ahora; si hace falta, se escribe un conversor aparte.
- **Replay con estado**: las respuestas que dependen del orden (por ejemplo, el handshake AT) se resuelven con el "siguiente rx tras ese tx"; si el discovery cambia el orden de peticiones, una traza vieja puede devolver respuestas desfasadas. Se acepta y se documenta.
- **Tamaño**: a ~10 lecturas/s, una hora son ~72k frames (~5 MB en SQLite). La retención de 20 sesiones lo acota; revisar con datos reales.
- **SDK 49**: confirmar que `expo-sharing`/`expo-file-system` de SDK 49 funcionan; la actualización de SDK es deuda P0 aparte (ARCHITECTURE_REVIEW).

## Fuera de alcance

Subir trazas a la nube, editor de trazas, compatibilidad con ELM327-emulator, GPS.

## Reconciliación con el código real (2026-11-28)

- **Selección de pipe**: `createVgateStack(options, pipeFactory)` recibe una `PipeFactory = (createReal) => BleBytePipe` (el pipe real se crea de forma perezosa, así el replay no instancia `BleManager`). `establishSession(address)` sin factory llama a `services/session_pipe_selector.ts:selectPipeFactory(address)`; con factory inyectada (tests) no lo toca.
- **Modo demo**: el replay se activa por **dirección** (`DEMO_ADDRESS = 'DEMO'`), no por el flag global: con el flag puesto, la reconexión automática a un Vgate real recibía datos sintéticos (hallazgo de `/code-review`). El flag «Modo demo» solo muestra el botón «Conectar en modo demo» en Ajustes.
- **Traza de demo**: se empaqueta como `assets/traces/demo_gasolina.json` (`{header, frames}` ya parseado), no `.jsonl`: Metro no importa `.jsonl` sin config extra. El JSONL es el formato de export/import (`parseTraceJsonl`/`serializeTraceJsonl`). Generador: `scripts/generate_demo_trace.js` (Node plano, determinista): 741 frames, PIDs 04/05/0C/0D/0F/11 con 60 ciclos.
- **`realtime`**: respeta la latencia tx→rx grabada de cada respuesta (no los huecos entre peticiones, que los marca el propio cliente).
- **Retención**: `purgeOldRecordings(19)` antes de crear la sesión nueva; además borra primero las sesiones con 0 frames (connect fallido tras crear la fila).
- **Exportar**: fichero en `cacheDirectory/traces/`, no se borra al compartir (en Android `shareAsync` puede resolver antes de que la app destino lo lea); se limpia en el siguiente export. MIME `text/plain`.
- **Anonimizado**: la respuesta a `0902`/`22F190` se sustituye entera por una sintética de un frame con 17 `X`; `startedAt` → `null`; `adapter` → `{}`; MACs borradas de `note`.
- Dependencias: `expo-file-system ~15.4.5`, `expo-sharing ~11.5.0` (las de `expo/bundledNativeModules.json` de SDK 49).

## Notas de cierre (parcial)

Grabación/replay en el puerto `BleBytePipe`, sin tocar connector/UDS/discovery; CA3 graba contra un ECU simulado y reproduce discovery + 10 lecturas con idéntico resultado. Queda pendiente: CA8 (demo en APK) y CA9 (trayecto real). Deuda abierta del review: anonimizador convierte respuestas VIN negativas en positivas sintéticas y no enmascara F18C; contadores de sesión en transacción separada; `selectPipeFactory` sin timeout si SQLite no responde.
