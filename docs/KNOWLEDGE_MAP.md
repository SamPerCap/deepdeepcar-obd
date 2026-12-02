# Knowledge Map — Q&A Index

Quick reference for finding answers to common questions.

**Format**: Question → File(s) where answer is located

## Project Overview

- *What's the project about?* → [README.md](../README.md), [PROJECT_DEFINITION.md](../PROJECT_DEFINITION.md)
- *What's the tech stack?* → [PROJECT_DEFINITION.md](../PROJECT_DEFINITION.md) §2
- *What's the architecture?* → [ARCHITECTURE.md](#) (coming after SPEC 0001)
- *How do I set up?* → [README.md](../README.md) Quick Start, [DEVELOPMENT.md](#)

## Development

- *How do I start backend dev?* → [README.md](../README.md) Commands, `npm run dev:backend`
- *How do I start mobile dev?* → [README.md](../README.md) Commands, `npm run dev:mobile`
- *What are naming conventions?* → [CLAUDE.md](../CLAUDE.md) §7
- *How do I add a new feature?* → [CLAUDE.md](../CLAUDE.md) §4 (Workflow), [specs/README.md](../specs/README.md)
- *What's the folder structure?* → [CLAUDE.md](../CLAUDE.md) §3

## Architecture & Design

- *What's Clean Architecture?* → [ARCHITECTURE.md](#) (TBD after SPEC 0001)
- *What's Dependency Injection?* → [ARCHITECTURE.md](#), [AGENTS.md](../AGENTS.md) (Arquitecto section)
- *How do I add a new adapter (BLE, Serial)?* → [ARCHITECTURE.md](#), [QUICK_REFERENCE.md](#)
- *What are the 4 layers?* → [ARCHITECTURE.md](#) (API, Application, Core, Infrastructure)

## Features & SPECs

- *How do I create a SPEC?* → [CLAUDE.md](../CLAUDE.md) §4.2
- *How do I validate a SPEC?* → [CLAUDE.md](../CLAUDE.md) §4.3
- *How do I implement a feature?* → [CLAUDE.md](../CLAUDE.md) §4.4 (Orchestrate)
- *What's the SPEC template?* → [CLAUDE.md](../CLAUDE.md) §5
- *Current SPEC status* → [PROJECT_METADATA.json](./PROJECT_METADATA.json)

## Testing

- *How do I write tests?* → [CLAUDE.md](../CLAUDE.md) §4.1 "Verificación de tests"
- *What's the test strategy?* → [PROJECT_DEFINITION.md](../PROJECT_DEFINITION.md) §7
- *How do I run tests?* → [README.md](../README.md) Commands
- *What's the coverage target?* → 80%+ (CLAUDE.md §6)

## Deployment & Production

- *How do I build APK for Android?* → Not yet buildable end-to-end — see [specs/ANDROID_MOBILE_ROADMAP.md](../specs/ANDROID_MOBILE_ROADMAP.md) (Fase 4, unstarted) and [README.md](../README.md) Android Build for the intended `eas build` command once Fases 1-3 land.
- *How do I deploy backend with Docker?* → [README.md](../README.md) Docker
- *How do I set environment variables?* → [.env.example](../.env.example)

## Home Screen, Navigation & 3D Model
- *How do I navigate between screens?* → SPEC 0008: React Navigation native stack in App.tsx (RootNavigator); Home initial, tap SensorMenu item navigates to Dashboard with sensor route param
- *How do I add a sensor to the menu?* → Edit SENSOR_CATALOG constant in packages/mobile/src/lib/sensor_catalog.ts (3 entries: IDE00193 bar LINEAR, IDE00201 mA LINEAR, IDE00202 boolean BITFIELD); add new SensorCatalogEntry object with { did, name, unit, kind, min?, max? }
- *Why does the app rotate to landscape now?* → SPEC 0031 reverts the portrait-only NFR from SPEC 0025: `packages/mobile/app.json` now has `"orientation": "default"` (not "portrait"), allowing the device orientation sensor to drive rotations. Android reads this from `android:screenOrientation="unspecified"` in AndroidManifest after `expo prebuild --clean` (Expo always emits the attribute; "unspecified" = system decides).
- *How is the hero vehicle silhouette styled?* → SPEC 0031: VehicleInfoCard hero has wireframe as an absolute full-bleed background layer (not a separate 140px box): `position: absolute`, `top/left/right/bottom: 0`, `resizeMode="cover"`, `opacity: 0.65`, `transform: [{ scaleX: -1.6 }, { scaleY: 1.6 }]` (mirror + scale, matching web `.hero-silhouette` CSS), `pointerEvents="none"`. Badge/name/meta render after the wireframe in JSX (paint order) to appear on top. Fallback for CA3 (if object-position 56%/50% is missed): add `translateX` in a later cycle; this SPEC ships with 50%/50% approximation.
- *How does the 3D model render in the home?* → SPEC 0009: Vehicle3D component (expo-gl GLView + expo-three Renderer + three.js Scene/Camera/GLTFLoader) mounted in VehicleInfoCard; auto-rotates the Seat Ibiza 3D model; fallback to placeholder if load fails
- *How is the 3D model optimized?* → SPEC 0009: gltf-transform optimize --compress meshopt --texture-size 512; original 45.83 MB → 6.35 MB (7x compression), meshopt decoder registered in GLTFLoader
- *What license does the 3D model have?* → CC BY-NC (Creative Commons Attribution Non-Commercial); atribución visible: "Modelo 3D: Ddiaz Design (CC BY-NC)" in VehicleInfoCard; no commercial use allowed
- *How do I mockear the 3D in jest tests?* → SPEC 0009: packages/mobile/__mocks__/expo-gl.js provides global jest mock (GLView = inert View, never fires onContextCreate); Vehicle3D stays in 'loading' → renders placeholder + atribución; 0008 tests still pass
- *Why doesn't the 3D render in jest?* → expo-gl is a native module; jest can't execute native GL calls; Vehicle3D tests use fallback behavior (smoke tests only, not real 3D rendering)
- *What's classifyByRange?* → Not used in 0008; SPEC 0008 uses sensor.min/max directly for Gauge bounds; classifyReading (from 0006) remains for LINEAR alerting, not invoked for BITFIELD

## Real-Time Dashboard & Local Persistence

- *How does the real-time dashboard work?* → DashboardScreen (React Native) polls GET /api/sensors/:id/readings every 500ms using useAutoRefresh hook (SPEC 0006), displays Gauge/AlertBanner/LineChart svg components with state derived from sensor response; SPEC 0008 parametrizes this by sensor (route params → sensor.did, sensor.name, sensor.min/max)
- *How do I change the polling interval?* → Edit interval parameter in useAutoRefresh call in DashboardScreen.tsx (default 500ms, SPEC 0006)
- *How is reading status classified (OK/Warning/Error)?* → Pure function classifyReading(value, range) in lib/sensor_status.ts: Error if value<2 or >25 (physical limits), Warning if outside range but in [2,25], OK if within range (SPEC 0006)
- *What is SensorReadingResponseDTO?* → Shared DTO in packages/shared/src/dto.ts, form { did, value, unit, withinRange, range: [min,max] }, used by GET /api/sensors/:id/readings (0003) and DashboardScreen polling (0006)
- *How is sensor data persisted locally?* → SPEC 0007 uses expo-sqlite on mobile: `useSensorHistory` hook (packages/mobile/src/hooks/) initializes DB, seeds history from disk on mount, and exposes fire-and-forget persist(); DashboardScreen calls persist(reading) after each refresh to store in local SQLite
- *How much sensor history is retained?* → 7 days by default (RETENTION_DAYS constant in lib/reading_retention.ts); cleanup runs on app startup via deleteOlderThan(cutoffMs(Date.now()))
- *What happens if SQLite fails?* → SPEC 0007 CA4 (robustness): all storage operations are try/caught; if SQLite fails, the app degrades to in-memory only (no crash, no data loss from real-time polling)
- *Why doesn't mobile sync sensor history to the backend?* → SPEC 0007 RF4 is DEFERRED — it requires a backend ingesta endpoint that doesn't exist yet (future SPEC). Currently mobile has local persistence only.
- *Why expo-sqlite instead of sqlite3 or TypeORM?* → sqlite3 is Node.js only (doesn't work in React Native/devices); TypeORM is too heavy for mobile; expo-sqlite is native to Expo SDK 49 and works in Expo Go (SPEC 0007 Reconciliation)

## Device Management

- *How do I get a device by id?* → `GET /api/devices/:id` [API.md](#) (SPEC 0005), returns DeviceDTO with isFavorite
- *How do I update a device (name/favorite)?* → `PUT /api/devices/:id` [API.md](#) (SPEC 0005), body: `{name?, isFavorite?}`
- *How do I delete a device?* → `DELETE /api/devices/:id` [API.md](#) (SPEC 0005), returns 204 No Content
- *How do I reconnect to a device by id?* → `POST /api/devices/:id/reconnect` [API.md](#) (SPEC 0005), updates lastConnected timestamp
- *What is isFavorite?* → Boolean field on Device entity (SPEC 0005), default false, can be updated via PUT
- *What's the difference between reconnect by address (0002) vs by id (0005)?* → 0002: POST /api/devices/reconnect + address in body; 0005: POST /api/devices/:id/reconnect + id in path

## Catálogo de Identificación & Telemetría Genérica

- *¿Cómo identifica la app qué es un PID/DID descubierto?* → [SPEC 0032](../specs/completed/0032_FEATURE_BundledSensorIdentificationCatalog.md) (Catálogo de Identificación Empaquetado). Función pura `identifyCodes()` cruza `DiscoveredCode` contra índice del catálogo (`obd_standard_catalog.json` + `vag_did_catalog.json`). Si existe en catálogo → `IdentifiedKnownSensor` con definición completa (nombre, unidad, fórmula); si no → `UnidentifiedSensor` (código técnico sin fórmula).
- *¿Dónde viven las fórmulas de decodificación ahora?* → SPEC 0032: Catálogos JSON en `packages/mobile/src/infrastructure/` (obd_standard_catalog.json, vag_did_catalog.json). El archivo legado `odx_formulas.json` (mobile) fue borrado en SPEC 0032 — su contenido migró al catálogo VAG. El patrón ODXFormula + ODXTranslator sigue funcionando sin cambios (puente `toOdxFormula()`).
- *¿Cuál es la serie de redefinición (0032-0034)?* → SPEC 0032 entrega catálogo empaquetado + identifyCodes(); SPEC 0033 ✅ COMPLETADA refactoriza sensor_reader.ts para usar catálogo (lectura unificada PID/DID); SPEC 0034 (backlog) entregará UI catálogo-dirigida (pantalla Catálogo) + documentación de identidad de sensores.
- *¿Cómo lee la app un PID estándar en vivo?* → [SPEC 0033](../specs/completed/0033_FEATURE_GeneralizedLiveReading_PidsAndDids.md) (Lectura Viva Generalizada). Función `readCode({kind:'PID', code:'0C'})` envía Mode 01 crudo (`[0x01, 0x0C]` al ELM327 vía BLE), valida eco (`0x41`), extrae data bytes y decodifica con fórmula del catálogo (SPEC 0032). Ejemplo: `[0x1A, 0xF8]` → 1726 rpm. Misma lógica para DIDs pero vía UDS 0x22.
- *¿Por qué hay un mutex de transporte?* → [SPEC 0033 §2](../specs/completed/0033_FEATURE_GeneralizedLiveReading_PidsAndDids.md): El pipe BLE (`react_native_ble_byte_pipe.ts`) tiene UN SOLO slot `pendingChunk` sin cola interna. Dos `send()` solapados → el 2º sobrescribe el handler del 1º; el 1º timeout mata el 2º. **Mitigación SPEC 0033**: mutex de promesas en `sensor_reader.ts` (`enqueueTransportOp()`) serializa TODA operación de transporte (`readSensor`, `readCode`, discovery). Tick de `useLiveReadings` es secuencial (no paralelo) con guard `inFlight` que salta ticks si uno anterior está pendiente. Resultado: cero corrupción, cero valores cruzados.
- *¿De dónde sale la lista de sensores de la Home/vista avanzada ahora?* → [SPEC 0034](../specs/completed/0034_FEATURE_CatalogDrivenTelemetryUi_ProductRedefinition.md) (UI Catálogo-Dirigida). Hook `useIdentifiedCatalog()` que cruza descubrimiento persistido en SQLite × catálogo empaquetado (SPEC 0032) con identificación de códigos (SPEC 0033). Si hay descubrimiento: lista sensores identificados + no-identificados. Si no: fallback VAG (3 HVAC históricos) con aviso de ejecutar descubrimiento en Ajustes.
- *¿Qué pasó con los paneles HVAC de la Home?* → Generalizados en SPEC 0034: en vez de hardcoding 3 DIDs HVAC (IDE00193/00201/00202), ahora la Home muestra cualquier sensor identificado del catálogo. Los HVAC siguen siendo las 3 entradas del catálogo VAG curado, pero su presentación es catálogo-dirigida (no UI-específica); la Home simplemente listas las entradas de `useIdentifiedCatalog()` con su nombre/unidad/estado. El componente `SensorMenu` que las hardcodeaba fue borrado en SPEC 0034.
- *¿Cómo migran los pins guardados?* → SPEC 0034 migración de formato: los pins persistidos en SQLite pre-0034 usaban formato ODX legado (`'IDE00193'`, `'IDE00201'`, `'IDE00202'`). SPEC 0034 migra a refs canónicas (`'DID:0093'`, `'DID:0001'`, `'DID:0002'`) al cargar: función `migrateStoredPin()` mapea odxId→ref canónica vía catálogo VAG; refs nuevas pasan tal cual; strings desconocidos se descartan. El primer toggle tras cargar re-persiste ya en formato canónico (write-through existente sin código extra). Retro-compat: CA4 verificado (pins antiguos sobreviven convertidos y siguen renderizando).

## OBD II & Protocols

- *What's UDS protocol?* → [RULES_OF_BUSINESS.md](#) (TBD), [PROJECT_DEFINITION.md](../PROJECT_DEFINITION.md) §4
- *What's the Vgate iCar Pro BLE setup?* → [.env.example](../.env.example), [DEVELOPMENT.md](#), [SPEC 0002](../specs/completed/0002_FEATURE_BLEDeviceDiscovery_VgateICarPro.md)
- *How does ELM327 codec translate UDS ↔ ASCII-hex?* → [SPEC 0011](../specs/active/0011_FEATURE_Vgate_BLE_Transport_ELM327.md), `packages/backend/src/infrastructure/ble/elm327_codec.ts` (pure UDS bytes ↔ ELM327 text/hex translation), `elm327_device_connector.ts` (orchestrates init + header + encode/decode using mockable BleBytePipe interface)
- *Does the mobile app need a backend to read sensors?* → No (SPEC 0024). `ReactNativeBleBytePipe` in `packages/mobile/src/infrastructure/ble/` connects directly to Vgate iCar Pro via `react-native-ble-plx`, eliminating the need for a Node backend. Same UDSHandler + Elm327DeviceConnector logic (copied from backend) run directly on Android. [SPEC 0024](../specs/active/0024_FEATURE_ReactNativeBleTransport_Elm327Standalone.md)
- *How does the mobile app talk to Vgate iCar Pro directly?* → [SPEC 0024](../specs/active/0024_FEATURE_ReactNativeBleTransport_Elm327Standalone.md): `ReactNativeBleBytePipe` (new class) implements the `BleBytePipe` interface using `react-native-ble-plx` SDK. It handles BLE connection by MAC, discover services/characteristics, notify subscription, and ELM327 protocol framing (accumulate bytes until terminatore 0x3E). Pair with `Elm327DeviceConnector` + `UDSHandler` (reused from backend) for full ELM327/UDS protocol stack.
- *How do sensor readings work?* → [PROJECT_DEFINITION.md](../PROJECT_DEFINITION.md) §4 (UDS + ODX), [SPEC 0003](../specs/completed/0003_FEATURE_UDSProtocolHandler_SensorReading.md), [SPEC 0004](../specs/completed/0004_FEATURE_SensorDataParser_ODXTranslation.md)
- *How do I read a sensor from the vehicle?* → [API.md](#) (GET /api/sensors/:id/readings), [SPEC 0003](../specs/completed/0003_FEATURE_UDSProtocolHandler_SensorReading.md) Data Flow
- *What's the UDS protocol?* → [SPEC 0003](../specs/completed/0003_FEATURE_UDSProtocolHandler_SensorReading.md) (ISO 14229, commands 10/22, sessions, timeout/retry)
- *How do I add a new DID (sensor byte mapping)?* → Edit `defaultDidMap()` in `infrastructure/did_codec.ts` (SPEC 0003)
- *How do I convert bytes to sensor values (ODX)?* → [SPEC 0004](../specs/completed/0004_FEATURE_SensorDataParser_ODXTranslation.md) (ISensorParser, ODXTranslator, formulas.json)
- *How do I add a new formula type (LINEAR, BITFIELD, LOOKUP)?* → Add to `odx_formula_schema.ts` + strategy in `odx_formula_strategies.ts` (exhaustive compile-time validation, SPEC 0004)
- *What error codes can UDS return?* → [SPEC 0003](../specs/completed/0003_FEATURE_UDSProtocolHandler_SensorReading.md) (UDS_NRC_MESSAGES in core/constants/uds_nrc.ts, HTTP status mapping in D10)
- *What are HVAC diagnostics?* → [RULES_OF_BUSINESS.md](#) (TBD)

## Web Desktop — 3D Viewer & Rendering

- *How is three.js integrated without a build step?* → SPEC 0016: three.js v0.155.0 vendored in `public/js/vendor/three.module.js` (ESM export from npm), resolved via `<script type="importmap">` in `index.html` that maps import `three` → `/js/vendor/three.module.js`. Zero runtime dependency of backend (pure static asset).
- *Why is the 3D viewer unit-tested without WebGL rendering?* → SPEC 0016 uses jsdom (no native WebGL), so `views/vehicle_3d.js` accepts a `three` parameter (Dependency Injection) allowing test to inject a mock. Deterministic logic (lifecycle, config, fallback) is 100% covered by tests; real render (CA4) is manual user verification in browser.
- *How does the 3D viewer gracefully degrade when WebGL is unavailable?* → SPEC 0016: `isWebGLAvailable()` checks if `canvas.getContext('webgl')` returns a truthy value; if false, init() skips mounting the 3D canvas and the Home displays the static placeholder fallback from SPEC 0015 (no error thrown).
- *What's the DI-for-IO pattern?* → Pattern used in SPEC 0014 (uPlot) and SPEC 0016 (three.js): modules accept external dependencies (three, uPlot, renderer) as parameters, allowing tests to inject mocks without real DOM/WebGL. Production code passes real instances; tests use doubles.
- *When is the 3D viewer lazy-loaded?* → SPEC 0016: `vehicle_3d_bootstrap.js` listens for `'home:rendered'` event from `home.js`; on receipt, it dynamically imports `views/vehicle_3d.js` and calls init(). On navigation away, dispose() is called. No cost paid on Devices/Telemetry views.
- *How do I add the GLB real model for the Seat Ibiza?* → Deferred (SPEC 0016 CA6): obtain the Seat Ibiza 6F .glb file, place in `public/assets/seat_ibiza.glb`, then in a future session call `GLTFLoader.load('/assets/seat_ibiza.glb')` inside the seam `loadVehicleModel(scene)` (currently a stub). The rest of the 3D lifecycle remains unchanged (OCP).

## Troubleshooting

- *Why doesn't my backend start?* → [DEVELOPMENT.md](#), [README.md](../README.md) Troubleshooting (TBD)
- *How do I debug BLE connection?* → [DEVELOPMENT.md](#) (TBD)
- *What's the error "Request Out Of Range" (7F 22 31)?* → [RULES_OF_BUSINESS.md](#) (TBD)

## Process & Methodology

- *What's the development workflow?* → [CLAUDE.md](../CLAUDE.md) §2 (Spec-Driven)
- *What's Spec-Driven Development?* → [CLAUDE.md](../CLAUDE.md) §2, §4
- *What are the agent roles?* → [AGENTS.md](../AGENTS.md)
- *How do retrospectives work?* → [CLAUDE.md](../CLAUDE.md) §4.4.2

## Git & Version Control

- *What's the commit message format?* → [CLAUDE.md](../CLAUDE.md) §7
- *What's the branch naming convention?* → [CLAUDE.md](../CLAUDE.md) §7
- *Can Claude commit code?* → No. Users only. See [CLAUDE.md](../CLAUDE.md) top

## Quick Links

- [CLAUDE.md](../CLAUDE.md) — Project rules & methodology
- [PROJECT_DEFINITION.md](../PROJECT_DEFINITION.md) — Tech decisions
- [AGENTS.md](../AGENTS.md) — Agent commands & prompts
- [README.md](../README.md) — Getting started
- [specs/README.md](../specs/README.md) — How SPECs work
- [PROJECT_METADATA.json](./PROJECT_METADATA.json) — Stats & dependencies

---

**Last Updated**: 2026-07-22 (after SPEC 0034 — Catalog-Driven Telemetry UI)  
**Note**: SPEC 0034 COMPLETADA (RF5→0035; CA6/CA7 manual); product identity redefined to generic OBD-II with VAG as first curated vehicle. Mobile app discovers any vehicle's sensors, identifies them against packaged catalog, and renders live telemetry of identified sensors.
