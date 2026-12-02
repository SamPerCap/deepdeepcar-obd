# Dependency Matrix — SPEC-to-SPEC Dependencies

Tracks which SPECs depend on or block others.

## Current State (Phase 1)

```
0001 ArchitectureFoundation
├─ BLOCKS: 0002, 0003, 0004, 0005, 0006, 0007, 0008, 0009
│  (All features depend on base architecture)
└─ DEPENDS_ON: (none — this is the foundation)
```

## Current & Planned Dependencies

```
0001 ArchitectureFoundation (foundation) — ✅ COMPLETADA
    ├─ 0002 BLEConnectionManager (adapter) — ✅ COMPLETADA
    │   ├─ 0003 UDSProtocolHandler (protocol) — ✅ COMPLETADA
    │   ├─ 0004 SensorDataParser (uses readings) — ✅ COMPLETADA
    │   └─ 0005 DeviceManagementAPI (CRUD by :id) — ✅ COMPLETADA
    │
    ├─ 0003 UDSProtocolHandler (protocol) — ✅ COMPLETADA (depends on 0002-BLE stub)
    │   ├─ 0004 SensorDataParser — ✅ COMPLETADA (autocontenido, no espera a 0003)
    │   └─ 0005 DeviceManagementAPI — ✅ COMPLETADA (extiende repos de 0002)
    │
    ├─ 0004 SensorDataParser (core logic) — ✅ COMPLETADA
    │   └─ 0005 DeviceManagementAPI — ✅ COMPLETADA (no depende, coexiste)
    │
    ├─ 0005 DeviceManagementAPI (CRUD + isFavorite) — ✅ COMPLETADA
    │   ├─ 0006 Real-time Dashboard — ✅ COMPLETADA (usó 0003 endpoint, no 0005 APIs)
    │   └─ 0007 SQLite Sync (sincronizará devices locales) — ✅ COMPLETADA
    │
    ├─ 0006 Real-time Dashboard (mobile UI) — ✅ COMPLETADA
    │   ├─ 0007 SQLite Sync (local device cache) — ✅ COMPLETADA
    │   └─ Depends on 0003 endpoint (GET /api/sensors/:id/readings)
    │
    ├─ 0007 SQLite Sync (local persistence) — ✅ COMPLETADA
    │   ├─ Depends on 0006 Real-time Dashboard (integración en DashboardScreen)
    │   ├─ Implementa: expo-sqlite wrapper, retention 7d, mobile-local persistence (NO backend sync — RF4 diferido)
    │   └─ Próximo: backend ingesta endpoint para sync (futura SPEC)
    │
    ├─ 0008 Home Screen & Navigation (mobile UI shell) — ✅ COMPLETADA
    │   ├─ Depends on 0006 Real-time Dashboard (DashboardScreen base)
    │   ├─ Depends on 0007 SQLite Sync (DashboardScreen integración)
    │   ├─ Implementa: React Navigation native stack, sensor_catalog, VehicleInfoCard, SensorMenu, BooleanIndicator, DashboardScreen parametrizado
    │   ├─ Propone: 3D modelo diferido a SPEC 0009 (requiere expo-gl + asset .glb)
    │   └─ Usa: HomeScreen shell, navegación entre screens, ramas LINEAR/BITFIELD en dashboard
    │
    ├─ 0009 Vehicle 3D Model (home screen) — ✅ COMPLETADA
    │   ├─ Depends on 0008 Home Screen (VehicleInfoCard component)
    │   ├─ Implementa: expo-gl + expo-three rendering, Seat Ibiza 3D, auto-rotation, fallback robusto, CC-BY-NC atribución
    │   ├─ Asset: packages/mobile/assets/models/seat_ibiza_fr.glb (6.35 MB meshopt-optimized)
    │   └─ Tests: 3 new (Vehicle3D smoke + fallback + atribución; 95→98 mobile total)
    │
    ├─ 0011 Vgate BLE Transport (ELM327) — ⏳ PARTIAL (core-delivered)
    │   ├─ Depends on 0010 Replay Harness (DI binding precedent) + 0003 UDSHandler (IDeviceConnector interface)
    │   ├─ Alcance entregado: Elm327DeviceConnector + elm327_codec (deterministic, pure); BleBytePipe interface + tests con mocked pipe
    │   ├─ Alcance diferido: concrete noble BLE pipe, DEVICE_CONNECTOR=ble binding, CA1/CA2 (hardware validation)
    │   ├─ Coverage: 36 new tests (19 elm327_codec + 17 elm327_device_connector), 100% coverage on new files; 276→312 backend total
    │   └─ Próximo: Hardware session para RF1, RF4, CA1, CA2 (escaneo/conexión real al Vgate, validación de lectura)
    │
    ├─ 0013 Devices UI (web CRUD) — ✅ COMPLETADA
    │   ├─ Depends on 0012 Desktop Web Shell (jest jsdom project + hash routing base)
    │   ├─ Alcance entregado: api_client.js (151 LOC, 8 methods, ApiError class), views/devices.js (197 LOC, render + delegated events), 18 web tests
    │   ├─ Coverage: 18 new web tests (9 api_client fetch mocks CA1/CA5 + 9 views render jsdom CA2), 100% coverage on new files; 320→338 backend total
    │   ├─ RF1-RF5 + CA1,CA2,CA5 automated; CA3,CA4,CA6 manual user verification (requires live backend)
    │   ├─ Desbloqueará: SPEC 0014 (Telemetry view — reutiliza api_client.js), SPEC 0015 (Home view)
    │   └─ Proporciona: api_client.js base (extended by 0014), fetch mock pattern para jsdom tests
    │
    ├─ 0014 Live Sensor Dashboard (web polling + uPlot) — ✅ COMPLETADA
    │   ├─ Depends on 0012 Desktop Web Shell (shell + jsdom project + hash routing)
    │   ├─ Depends on 0013 Devices UI (readSensor() extends api_client.js)
    │   ├─ Depends on 0010 Replay Harness (para CA7 manual verify con datos guionizados)
    │   ├─ Alcance entregado: sensor_catalog.js (20 LOC, 3 DIDs local mirror), polling.js (50 LOC, generic loop + pause/resume), chart.js wrapper (57 LOC, uPlot v1.6.31 abstraction), views/dashboard.js (240 LOC, gauge + chart render + viewmodel), readSensor(did) addition to api_client.js
    │   ├─ Dependencia nueva: uPlot v1.6.31 vendored (40KB minified, self-hosted in public/js/vendor/ — primer drop-in moderno permitido)
    │   ├─ Coverage: 27 new web tests (14 dashboard_viewmodel CA1/RF1/RF2 + 7 polling CA2-CA5/RF3-RF5 + 6 chart_window CA5/RF2b), 100% coverage on new files; 338→365 backend total, 6→6 jest web suites, 36→39 total suites
    │   ├─ RF1-RF6 + CA1-CA5 automated; CA6-CA7 manual user verification (performance, live values, range bands)
    │   ├─ **Known gap CA7:** uPlot range-band visual overlay NOT yet drawn (only gauge shows in/out range) — manual verify with live data
    │   ├─ Proporciona: sensor_catalog.js para 0015 (Home view), polling + chart pattern para futuras telemetrías
    │
    └─ 0015 Home / Vehicle Info + Sensor Menu (web desktop) — ✅ COMPLETADA
        ├─ Depends on 0012 Desktop Web Shell (shell + jsdom project + chip `#vehicle-name`)
        ├─ Depends on 0013 Devices UI (api_client.js reutilizado para GET /api/devices)
        ├─ Depends on 0014 Live Sensor Dashboard (sensor_catalog.js reutilizado para menú)
        ├─ Alcance entregado: vehicle_info.js (13 LOC, static data Seat Ibiza 6F MQB A0), views/home.js (funciones render puro: renderVehicleCard, renderSensorMenu, renderConnectionStatus, renderVehicle3dSlot, wireVehicleName, isAnyConnected), home section en index.html con #vehicle-3d-slot
        ├─ Contrato para 0016: `#vehicle-3d-slot` (id/class congelados, no renombrar), `vehicle_info.js` fuente única de datos vehículo (marca/modelo/plataforma)
        ├─ Coverage: 20 new web tests (1 new suite web_home_render.test.ts), 100% coverage on new files; 365→385 backend total, 39→40 total suites
        ├─ RF1,RF2,RF4,RF6,RF8 + CA2,CA2b,CA2c,CA4 automated; CA1,CA3,CA5,CA6 + RF3,RF5,RF7 manual user verification (navigation, layout, visual)
        ├─ **Web-data series 0012→0013→0014→0015 COMPLETADA** — Shell → CRUD → Polling/Chart → Home/Hub
        └─ Proporciona: `#vehicle-3d-slot` + `vehicle_info.js` a SPEC 0016 (3D web viewer), patrón render puro + delegated events para futuras vistas web
```

## Execution Order — Actual vs Recommended

**Original recommendation**:
1. ✅ 0001 — Architecture Foundation
2. ✅ 0002 — BLE Connection
3. → 0003 — UDS Protocol Handler
4. → 0004 — Sensor Data Parser
5. → 0005 — HVAC Diagnostics (optional for MVP v1)

**Actual execution**:
1. ✅ 0001 — Architecture Foundation (2026-07-03)
2. ✅ 0002 — BLE Connection (2026-07-03)
3. ✅ 0004 — Sensor Data Parser (2026-07-03) ← **SALTÓ a 0004 antes de 0003**
4. ✅ 0003 — UDS Protocol Handler (2026-07-03, completada post-0004)

**Decisión de inversión de orden**: 0004 se implementó antes de 0003 porque:
- ODXTranslator es autocontenido (did + Buffer → SensorValue)
- SPEC 0003 lo consumirá vía ISensorParser cuando se implemente
- No hay dependencia real en la otra dirección
- Permite validar el patrón adaptador (estrategias, Zod, DI) en aislamiento

**Critical path actualizado** (fastest to MVP):
1. ✅ 0001 — Architecture Foundation
2. ✅ 0002 — BLE Connection
3. ✅ 0004 — Sensor Data Parser (implementado)
4. ✅ 0003 — UDS Protocol Handler (completado)
5. → 0005 — HVAC Diagnostics (optional for MVP v1)
6. → 0006 — React Native Scaffold
7. → 0008 — API Integration (backend-mobile)
8. → 0009 — APK Build

**Parallel opportunities** (unchanged):
- 0002 (BLE) + 0003 (UDS) could have started in parallel after 0001, pero 0004 se hizo primero
- 0006 (Mobile scaffold) puede empezar después de 0001 sin esperar backend features

**Skip for MVP**:
- 0005 (HVAC Diagnostics) — Phase 2 nice-to-have
- 0007 (Advanced UI) — Phase 2

---

## Blocking Matrix

| SPEC | Can Start After | Blocked Until | Status |
|------|-----------------|---------------|--------|
| 0001 | Immediately | - | ✅ COMPLETADA |
| 0002 | 0001 | - | ✅ COMPLETADA |
| 0003 | 0001 (or 0002) | - | ✅ COMPLETADA |
| 0004 | 0001 (ideally 0002+0003, pero se hizo después de 0002) | - | ✅ COMPLETADA |
| 0005 | 0002 (extiende InMemoryDeviceRepository) | 0002 complete | ✅ COMPLETADA |
| 0006 | 0003 (usa GET /api/sensors/:id/readings) | 0003 complete | ✅ COMPLETADA |
| 0007 | 0006 (integración en DashboardScreen) | 0006 complete | ✅ COMPLETADA |
| 0008 | 0006 + 0007 (parametrización dashboard + navegación) | 0006, 0007 complete | ✅ COMPLETADA |
| 0009 | 0008 (VehicleInfoCard component) | 0008 complete | ✅ COMPLETADA |
| 0011 | 0010 + 0003 (replay harness precedent, IDeviceConnector interface) | 0010, 0003 complete | ⏳ PARTIAL (core-delivered: ELM327 codec + connector logic + 36 tests; deferred: noble BLE pipe, DEVICE_CONNECTOR binding, hardware CA) |
| 0013 | 0012 (jest jsdom project + hash routing shell) | 0012 complete | ✅ COMPLETADA |
| 0014 | 0012, 0013 (shell + jsdom project, api_client.js reutilizado) | 0012, 0013 complete | ✅ COMPLETADA |
| 0015 | 0012, 0013, 0014 (shell + jsdom, api_client.js, sensor_catalog.js) | 0012, 0013, 0014 complete | ✅ COMPLETADA |
| 0016 | 0015 (#vehicle-3d-slot + vehicle_info.js source) | 0015 complete | ⏳ BACKLOG (3D web viewer three.js, monta en #vehicle-3d-slot contrato) |
| 0031 | 0025 (extiende hero design system), 0030 (empaquetado previo) | 0025, 0030 complete | ✅ COMPLETADA |
| 0032 | 0017 (discovery persistence), 0028 (descubrimiento on-device) | 0017, 0028 complete | ✅ COMPLETADA |
| 0033 | 0032 (catálogo empaquetado) | 0032 complete | ✅ COMPLETADA (CA6 hardware pendiente, no bloquea) |
| 0034 | 0032, 0033 (serie redefinición telemetría genérica) | 0032, 0033 complete | ✅ COMPLETADA (RF5→0035; CA6/CA7 hardware/visual pendiente) |
| 0035 | 0032, 0033, 0034 (Dashboard genérico, RF5 de 0034) | 0034 complete | ⏳ BACKLOG |

**Nota**: 0003 y 0004 no tienen dependencia mutua (0004 no espera 0003, es autocontenido); ahora ambas están completas y alimentan a 0005. 0009 depende de 0008 para integración en VehicleInfoCard. 0012/0013/0014/0015 forman la serie web-data — cada una reutiliza módulos de las anteriores. 0016 depende de 0015 para el contrato de slot + datos vehículo. 0031 revierte NFR portrait-only de 0025 y rehace hero wireframe como capa de fondo absoluta con paridad web; cierra todas las Fases (1-5) del roadmap mobile.

---

## Notes

- **Hard dependencies** (marked with →) must complete before next
- **Soft dependencies** (marked with |) can start but wait for optimal integration
- **Parallel work** reduces total timeline significantly
- Update this matrix after each `/orchestrate-feature`

---

**Last Updated**: 2026-07-22 (after SPEC 0034)  
**Maintained by**: Agente Docs (automatically after each orchestration)

---

## Milestone: Phase 1 Complete — Backend + Web Desktop Series (SPEC 0001-0015)

✅ **0001 Architecture Foundation** (2026-07-02)  
✅ **0002 BLE Device Discovery** (2026-07-03)  
✅ **0003 UDS Protocol Handler** (2026-07-03)  
✅ **0004 Sensor Data Parser (ODX)** (2026-07-03)  
✅ **0005 Device Management API** (2026-07-04)  
✅ **0006 Real-time Dashboard** (2026-07-04)  
✅ **0007 Local Data Persistence (SQLite)** (2026-07-05)  
✅ **0008 Home Screen & Navigation** (2026-07-06)  
✅ **0009 Vehicle 3D Model** (2026-07-06)  
✅ **0012 Desktop Web Shell** (2026-07-07)  
✅ **0013 Devices UI + api_client.js** (2026-07-07)  
✅ **0014 Live Sensor Dashboard (polling + uPlot)** (2026-07-07)  
✅ **0015 Home / Vehicle Info + Sensor Menu** (2026-07-07)

⏳ **0011 Vgate BLE Transport (ELM327) — Partial Core-Delivered** (2026-07-06)

**Backlog**: 0016 (3D Web Viewer — three.js + #vehicle-3d-slot contract from 0015)  
**Active**: SPEC 0011 (deterministic ELM327 codec + connector; hardware session pending)  
**Next Phase**: SPEC 0016 (3D web viewer three.js, monta en #vehicle-3d-slot), then hardware session (0011 RF1/RF4/CA1/CA2)
