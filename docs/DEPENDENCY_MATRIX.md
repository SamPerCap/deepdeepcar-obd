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
0001 ArchitectureFoundation (foundation) — ✅ COMPLETED
    ├─ 0002 BLEConnectionManager (adapter) — ✅ COMPLETED
    │   ├─ 0003 UDSProtocolHandler (protocol) — ✅ COMPLETED
    │   ├─ 0004 SensorDataParser (uses readings) — ✅ COMPLETED
    │   └─ 0005 DeviceManagementAPI (CRUD by :id) — ✅ COMPLETED
    │
    ├─ 0003 UDSProtocolHandler (protocol) — ✅ COMPLETED (depends on 0002-BLE stub)
    │   ├─ 0004 SensorDataParser — ✅ COMPLETED (self-contained, does not wait for 0003)
    │   └─ 0005 DeviceManagementAPI — ✅ COMPLETED (extends the repos of 0002)
    │
    ├─ 0004 SensorDataParser (core logic) — ✅ COMPLETED
    │   └─ 0005 DeviceManagementAPI — ✅ COMPLETED (no depende, coexiste)
    │
    ├─ 0005 DeviceManagementAPI (CRUD + isFavorite) — ✅ COMPLETED
    │   ├─ 0006 Real-time Dashboard — ✅ COMPLETED (used the 0003 endpoint, not the 0005 APIs)
    │   └─ 0007 SQLite Sync (will sync local devices) — ✅ COMPLETED
    │
    ├─ 0006 Real-time Dashboard (mobile UI) — ✅ COMPLETED
    │   ├─ 0007 SQLite Sync (local device cache) — ✅ COMPLETED
    │   └─ Depends on 0003 endpoint (GET /api/sensors/:id/readings)
    │
    ├─ 0007 SQLite Sync (local persistence) — ✅ COMPLETED
    │   ├─ Depends on 0006 Real-time Dashboard (integration in DashboardScreen)
    │   ├─ Implements: expo-sqlite wrapper, retention 7d, mobile-local persistence (NO backend sync — RF4 deferred)
    │   └─ Next: backend ingestion endpoint for sync (future SPEC)
    │
    ├─ 0008 Home Screen & Navigation (mobile UI shell) — ✅ COMPLETED
    │   ├─ Depends on 0006 Real-time Dashboard (DashboardScreen base)
    │   ├─ Depends on 0007 SQLite Sync (DashboardScreen integration)
    │   ├─ Implements: React Navigation native stack, sensor_catalog, VehicleInfoCard, SensorMenu, BooleanIndicator, parametrized DashboardScreen
    │   ├─ Proposes: 3D model deferred to SPEC 0009 (requires expo-gl + .glb asset)
    │   └─ Uses: HomeScreen shell, navigation between screens, LINEAR/BITFIELD branches in the dashboard
    │
    ├─ 0009 Vehicle 3D Model (home screen) — ✅ COMPLETED
    │   ├─ Depends on 0008 Home Screen (VehicleInfoCard component)
    │   ├─ Implements: expo-gl + expo-three rendering, Seat Ibiza 3D, auto-rotation, robust fallback, CC-BY-NC attribution
    │   ├─ Asset: packages/mobile/assets/models/seat_ibiza_fr.glb (6.35 MB meshopt-optimized)
    │   └─ Tests: 3 new (Vehicle3D smoke + fallback + attribution; 95→98 mobile total)
    │
    ├─ 0011 Vgate BLE Transport (ELM327) — ⏳ PARTIAL (core-delivered)
    │   ├─ Depends on 0010 Replay Harness (DI binding precedent) + 0003 UDSHandler (IDeviceConnector interface)
    │   ├─ Delivered scope: Elm327DeviceConnector + elm327_codec (deterministic, pure); BleBytePipe interface + tests with a mocked pipe
    │   ├─ Deferred scope: concrete noble BLE pipe, DEVICE_CONNECTOR=ble binding, AC1/AC2 (hardware validation)
    │   ├─ Coverage: 36 new tests (19 elm327_codec + 17 elm327_device_connector), 100% coverage on new files; 276→312 backend total
    │   └─ Next: Hardware session for RF1, RF4, AC1, AC2 (real scan/connection to the Vgate, reading validation)
    │
    ├─ 0013 Devices UI (web CRUD) — ✅ COMPLETED
    │   ├─ Depends on 0012 Desktop Web Shell (jest jsdom project + hash routing base)
    │   ├─ Delivered scope: api_client.js (151 LOC, 8 methods, ApiError class), views/devices.js (197 LOC, render + delegated events), 18 web tests
    │   ├─ Coverage: 18 new web tests (9 api_client fetch mocks AC1/AC5 + 9 views render jsdom AC2), 100% coverage on new files; 320→338 backend total
    │   ├─ RF1-RF5 + AC1,AC2,AC5 automated; AC3,AC4,AC6 manual user verification (requires live backend)
    │   ├─ Will unblock: SPEC 0014 (Telemetry view — reuses api_client.js), SPEC 0015 (Home view)
    │   └─ Provides: api_client.js base (extended by 0014), fetch mock pattern for jsdom tests
    │
    ├─ 0014 Live Sensor Dashboard (web polling + uPlot) — ✅ COMPLETED
    │   ├─ Depends on 0012 Desktop Web Shell (shell + jsdom project + hash routing)
    │   ├─ Depends on 0013 Devices UI (readSensor() extends api_client.js)
    │   ├─ Depends on 0010 Replay Harness (for AC7 manual verification with scripted data)
    │   ├─ Delivered scope: sensor_catalog.js (20 LOC, 3 DIDs local mirror), polling.js (50 LOC, generic loop + pause/resume), chart.js wrapper (57 LOC, uPlot v1.6.31 abstraction), views/dashboard.js (240 LOC, gauge + chart render + viewmodel), readSensor(did) addition to api_client.js
    │   ├─ New dependency: uPlot v1.6.31 vendored (40KB minified, self-hosted in public/js/vendor/ — first modern drop-in allowed)
    │   ├─ Coverage: 27 new web tests (14 dashboard_viewmodel AC1/RF1/RF2 + 7 polling AC2-AC5/RF3-RF5 + 6 chart_window AC5/RF2b), 100% coverage on new files; 338→365 backend total, 6→6 jest web suites, 36→39 total suites
    │   ├─ RF1-RF6 + AC1-AC5 automated; AC6-AC7 manual user verification (performance, live values, range bands)
    │   ├─ **Known gap AC7:** uPlot range-band visual overlay NOT yet drawn (only gauge shows in/out range) — manual verify with live data
    │   ├─ Provides: sensor_catalog.js for 0015 (Home view), polling + chart pattern for future telemetry views
    │
    └─ 0015 Home / Vehicle Info + Sensor Menu (web desktop) — ✅ COMPLETED
        ├─ Depends on 0012 Desktop Web Shell (shell + jsdom project + chip `#vehicle-name`)
        ├─ Depends on 0013 Devices UI (api_client.js reused for GET /api/devices)
        ├─ Depends on 0014 Live Sensor Dashboard (sensor_catalog.js reused for the menu)
        ├─ Delivered scope: vehicle_info.js (13 LOC, static data Seat Ibiza 6F MQB A0), views/home.js (pure render functions: renderVehicleCard, renderSensorMenu, renderConnectionStatus, renderVehicle3dSlot, wireVehicleName, isAnyConnected), home section in index.html con #vehicle-3d-slot
        ├─ Contract for 0016: `#vehicle-3d-slot` (id/class frozen, do not rename), `vehicle_info.js` single source of vehicle data (make/model/platform)
        ├─ Coverage: 20 new web tests (1 new suite web_home_render.test.ts), 100% coverage on new files; 365→385 backend total, 39→40 total suites
        ├─ RF1,RF2,RF4,RF6,RF8 + AC2,AC2b,AC2c,AC4 automated; AC1,AC3,AC5,AC6 + RF3,RF5,RF7 manual user verification (navigation, layout, visual)
        ├─ **Web-data series 0012→0013→0014→0015 COMPLETED** — Shell → CRUD → Polling/Chart → Home/Hub
        └─ Provides: `#vehicle-3d-slot` + `vehicle_info.js` to SPEC 0016 (3D web viewer), pure render + delegated events pattern for future web views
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
3. ✅ 0004 — Sensor Data Parser (2026-07-03) ← **JUMPED to 0004 before 0003**
4. ✅ 0003 — UDS Protocol Handler (2026-07-03, completada post-0004)

**Order-inversion decision**: 0004 was implemented before 0003 because:
- ODXTranslator is self-contained (did + Buffer → SensorValue)
- SPEC 0003 will consume it via ISensorParser once implemented
- There is no real dependency in the other direction
- Allows validating the adapter pattern (strategies, Zod, DI) in isolation

**Updated critical path** (fastest to MVP):
1. ✅ 0001 — Architecture Foundation
2. ✅ 0002 — BLE Connection
3. ✅ 0004 — Sensor Data Parser (implemented)
4. ✅ 0003 — UDS Protocol Handler (completed)
5. → 0005 — HVAC Diagnostics (optional for MVP v1)
6. → 0006 — React Native Scaffold
7. → 0008 — API Integration (backend-mobile)
8. → 0009 — APK Build

**Parallel opportunities** (unchanged):
- 0002 (BLE) + 0003 (UDS) could have started in parallel after 0001, but 0004 was done first
- 0006 (Mobile scaffold) can start after 0001 without waiting for backend features

**Skip for MVP**:
- 0005 (HVAC Diagnostics) — Phase 2 nice-to-have
- 0007 (Advanced UI) — Phase 2

---

## Blocking Matrix

| SPEC | Can Start After | Blocked Until | Status |
|------|-----------------|---------------|--------|
| 0001 | Immediately | - | ✅ COMPLETED |
| 0002 | 0001 | - | ✅ COMPLETED |
| 0003 | 0001 (or 0002) | - | ✅ COMPLETED |
| 0004 | 0001 (ideally 0002+0003, but done after 0002) | - | ✅ COMPLETED |
| 0005 | 0002 (extends InMemoryDeviceRepository) | 0002 complete | ✅ COMPLETED |
| 0006 | 0003 (uses GET /api/sensors/:id/readings) | 0003 complete | ✅ COMPLETED |
| 0007 | 0006 (integration in DashboardScreen) | 0006 complete | ✅ COMPLETED |
| 0008 | 0006 + 0007 (dashboard parametrization + navigation) | 0006, 0007 complete | ✅ COMPLETED |
| 0009 | 0008 (VehicleInfoCard component) | 0008 complete | ✅ COMPLETED |
| 0011 | 0010 + 0003 (replay harness precedent, IDeviceConnector interface) | 0010, 0003 complete | ⏳ PARTIAL (core-delivered: ELM327 codec + connector logic + 36 tests; deferred: noble BLE pipe, DEVICE_CONNECTOR binding, hardware CA) |
| 0013 | 0012 (jest jsdom project + hash routing shell) | 0012 complete | ✅ COMPLETED |
| 0014 | 0012, 0013 (shell + jsdom project, api_client.js reused) | 0012, 0013 complete | ✅ COMPLETED |
| 0015 | 0012, 0013, 0014 (shell + jsdom, api_client.js, sensor_catalog.js) | 0012, 0013, 0014 complete | ✅ COMPLETED |
| 0016 | 0015 (#vehicle-3d-slot + vehicle_info.js source) | 0015 complete | ⏳ BACKLOG (3D web viewer three.js, mounts in the #vehicle-3d-slot contract) |
| 0031 | 0025 (extends hero design system), 0030 (prior packaging) | 0025, 0030 complete | ✅ COMPLETED |
| 0032 | 0017 (discovery persistence), 0028 (on-device discovery) | 0017, 0028 complete | ✅ COMPLETED |
| 0033 | 0032 (bundled catalog) | 0032 complete | ✅ COMPLETED (AC6 hardware pending, does not block) |
| 0034 | 0032, 0033 (generic telemetry redefinition series) | 0032, 0033 complete | ✅ COMPLETED (RF5→0035; AC6/AC7 hardware/visual pending) |
| 0035 | 0032, 0033, 0034 (generic Dashboard, RF5 of 0034) | 0034 complete | ⏳ BACKLOG |

**Note**: 0003 and 0004 have no mutual dependency (0004 does not wait for 0003, it is self-contained); both are now complete and feed 0005. 0009 depends on 0008 for integration in VehicleInfoCard. 0012/0013/0014/0015 form the web-data series — each one reuses modules from the previous ones. 0016 depends on 0015 for the slot contract + vehicle data. 0031 reverts the portrait-only NFR of 0025 and rebuilds the hero wireframe as an absolute background layer with web parity; it closes all Phases (1-5) of the mobile roadmap.

---

## Notes

- **Hard dependencies** (marked with →) must complete before next
- **Soft dependencies** (marked with |) can start but wait for optimal integration
- **Parallel work** reduces total timeline significantly
- Update this matrix after each `/orchestrate-feature`

---

**Last Updated**: 2026-07-22 (after SPEC 0034)  
**Maintained by**: Docs Agent (automatically after each orchestration)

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
**Next Phase**: SPEC 0016 (3D web viewer three.js, mounts in #vehicle-3d-slot), then hardware session (0011 RF1/RF4/AC1/AC2)
