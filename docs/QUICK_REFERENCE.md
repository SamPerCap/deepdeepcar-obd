# Quick Reference — Commands, Patterns, Checklists

## 🚀 Essential Commands

### Setup
```bash
cd E:\Code\DeepDeepCar
npm install                # Install all packages
docker-compose up -d      # Start PostgreSQL + Redis
```

### Development
```bash
npm run dev                  # Backend + Mobile (concurrent)
npm run dev:backend          # Backend only (http://localhost:3000)
npm run dev:mobile           # Mobile only (Expo)
```

### Testing
```bash
npm run test                 # All packages
npm run test:backend         # Backend only
npm run test:mobile          # Mobile only
npm run type-check           # TypeScript strict mode
```

> **⚠️ Windows/Git Bash gap (confirmed in the retrospectives of SPEC 0001 and 0002)**: `npx jest` invoked from the monorepo root (or even `yarn test:backend`/`yarn test:mobile` in some shells) may fail with
> `Cannot find module '...\node_modules\node_modules\jest\bin\jest.js'` because of a resolution problem with the `.bin/jest` shim on Windows/Git Bash, even though the code and the tests are correct.
> **Verified command that does work** (direct invocation of the binary, bypasses the shim):
> ```bash
> cd packages/backend && ../../node_modules/.bin/jest.cmd --silent
> cd packages/mobile  && ../../node_modules/.bin/jest.cmd --silent
> ```
> Use this to verify tests reliably in this environment before assuming that an `npx jest`/`yarn test` failure is a real code failure.

> **⚠️ `yarn` is not in the PATH (added after SPEC 0006) — SUPERSEDED by the 2026-07-11 decision**: neither the Bash tool nor PowerShell had `yarn` directly available in this environment, and `corepack enable` does not work either without administrator permissions (confirmed on two different machines). That is why the project adopted **npm** as the official package manager (see the header of `CLAUDE.md`) — there is no longer any need to install/activate yarn for anything.

> **⚠️ Tests of async hooks + fake timers (added after SPEC 0006)**: if a hook does an `await` inside a `setInterval`/`setTimeout` tick (e.g. an `inFlight` guard that is reset in an async `finally`), use **`await jest.advanceTimersByTimeAsync(ms)`** (not the synchronous `advanceTimersByTime`) so that microtasks are drained between ticks — otherwise the 2nd tick may see the previous unresolved async state. This is not a production bug (with real timers the microtask is always drained); it is a test requirement.

> **⚠️ `jest.mock()` hoisting — only `mock*` variables in the factory (added after SPEC 0007)**: `jest.mock('module', factory)` is hoisted to the top of the file, so the factory **CANNOT reference module variables** unless their name starts with `mock` (jest allowlist). If you need shared state for a mock (e.g. capturing executed SQL, forcing an error), name it `mockExecCalls`, `mockFailNext`, etc. — otherwise it fails with `The module factory of jest.mock() is not allowed to reference any out-of-scope variables`.

> **⚠️ Global `coverageThreshold` 80% (mobile) — covers native module wrappers (added after SPEC 0007)**: the mobile jest config has an 80% coverage threshold. When adding a service that wraps a native module (e.g. `storage.ts` over `expo-sqlite`), you must test it with a **mock of the native module** (not just the pure functions), or the suite fails on coverage even though all tests pass. Keep the logic testable in pure `lib/` functions and mock only the wrapper.

### Polling + Live Charts (SPEC 0014 — reusable patterns)

**Generic polling loop** (web):
```javascript
import { createPoller } from './polling.js'
import { readSensor } from './api_client.js'

// Create a reusable poller
const poller = createPoller(
  async (did) => readSensor(did),
  2000  // interval 2s
)

// Start polling a specific sensor
await poller.start('IDE00193')

// Pause/resume (e.g. when user clicks toggle)
poller.pause()    // stops fetches, but poller stays attached
poller.resume()   // resumes immediately

// Change interval dynamically
poller.setInterval(5000)  // now polls every 5s

// Cleanup
poller.stop()
```

**Live time-series chart** (web, uPlot-wrapped):
```javascript
import { createChart } from './chart.js'

const container = document.getElementById('chart')
const chart = createChart(container, [5, 16])  // range [min, max]

// Add real-time points from polling
const updateChart = (timestamp, value) => {
  chart.addPoint(timestamp, value)  // sliding window auto-management
}

// Change sensor → reset chart
chart.reset()
```

**Sensor viewmodel** (pure, testable):
```javascript
import { toSensorViewModel } from './views/dashboard.js'
import { getSensor } from './sensor_catalog.js'

const dto = { did: 'IDE00193', value: 12, unit: 'bar', withinRange: true, range: [5, 16] }
const entry = getSensor('IDE00193')  // LINEAR { name, unit, kind }

const vm = toSensorViewModel(entry, dto)
// → { value: 12, unit: 'bar', range: [5, 16], fraction: 0.45, withinRange: true, status: 'ok', message: null }
```

### Iterating on protocols WITHOUT a dongle (SPEC 0010 — replay harness)
```bash
# Start the backend with the replay connector: the HTTP→UDS→ODX pipeline
# returns scripted deterministic values (no 503), ideal for iterating.
cd packages/backend
# PowerShell:  $env:DEVICE_CONNECTOR='replay'; npm run dev
# Git Bash:    DEVICE_CONNECTOR=replay <backend start command>
curl http://localhost:3000/api/sensors/IDE00193/readings
# → 200 { did:'IDE00193', value:12, unit:'bar', withinRange:true, range:[5,16] }
# Per-DID data in src/infrastructure/replay_seed.ts (edit it there to try values).
# Without DEVICE_CONNECTOR (or =ble) → real BLE connector (today a stub → 503).
```

### ELM327 Codec & Transport (SPEC 0011 — core-delivered, hardware deferred)

**Status**: Deterministic core completed (codec + connector logic + 36 tests, 100% coverage). Noble BLE transport + hardware validation deferred.

```typescript
// The ELM327 codec translates UDS bytes ↔ ASCII-hex commands/responses
// File: packages/backend/src/infrastructure/ble/elm327_codec.ts

import { elm327Encode, elm327Decode } from '@/infrastructure/ble/elm327_codec'

// Example: UDSHandler wants to send [0x22, 0x00, 0x93] (ReadDataByIdentifier for IDE00193)
const udsBytes = Buffer.from([0x22, 0x00, 0x93])

// Encode: generates the sequence of ELM327 commands
const commands = elm327Encode(udsBytes)
// → ["ATZ", "ATE0", "ATSP6", "ATSH 7E8", "2200 93"]

// The BleBytePipe (mockable interface) sends them to the dongle and accumulates responses:
// "7E8 03 62 00 93 0C" (hex ASCII)

// Decode: translates back to UDS bytes
const responseBytes = elm327Decode("7E8 03 62 00 93 0C")
// → Buffer([0x62, 0x00, 0x93, 0x0C]) — response ready for UDSHandler

// Elm327DeviceConnector orchestrates all of this (connect, init ELM327, send, decode):
import { Elm327DeviceConnector } from '@/infrastructure/ble/elm327_device_connector'

const connector = new Elm327DeviceConnector(mockBleBytePipe) // mockBleBytePipe for tests
await connector.connect('00:11:22:33:44:55')  // Vgate MAC
const response = await connector.send(udsBytes)  // Returns decoded Buffer
```

**Tests (36 total, 100% coverage)**:
- `elm327_codec.test.ts` (19): encode/decode with multiple cases, edge cases
- `elm327_device_connector.test.ts` (17): init, send, disconnect, timeouts, errors

**Next**:
- Hardware session: concrete BleBytePipe impl. with `@abandonware/noble`
- Binding en DI: `DEVICE_CONNECTOR=ble` → Elm327DeviceConnector
- Manual AC1/AC2: real Vgate reading, stability

### Production
```bash
npm run build                                        # Build all packages
docker-compose up -d                                  # Databases
npm run build --workspace @deepdeepcar/backend        # Backend for Docker
npm run build --workspace @deepdeepcar/mobile         # Mobile APK via Expo
```

### Database
```bash
# Inside backend directory
cd packages/backend
npm run typeorm migration:generate -n MigrationName
npm run typeorm migration:run
```

---

## 🔄 Sensor Parser (ODX Translation) — SPEC 0004 Pattern

### Getting the Parser via DI

```typescript
// packages/backend/src/api/routes/sensors.ts
import { container } from '@/di_container'
import { ISensorParser } from '@/core/interfaces'
import { TYPES } from '@/types'

const sensorParser = container.get<ISensorParser>(TYPES.SensorParser)

router.get('/sensors/:did/read', async (req, res) => {
  try {
    const { did } = req.params
    const rawBytes = Buffer.from(req.body.data) // From UDS
    
    const sensorValue = sensorParser.parse(did, rawBytes)
    
    res.json({
      value: sensorValue.value,
      unit: sensorValue.unit,
      isInRange: sensorValue.isWithinRange(), // method, not property
      normalRange: sensorValue.normalRange // [min, max] tuple
    })
  } catch (error) {
    if (error instanceof ODXError) {
      res.status(404).json({ error: error.message })
    } else if (error instanceof ParseError) {
      res.status(400).json({ error: error.message })
    }
  }
})
```

### Adding a New DID (Formula)

```json
// packages/backend/src/infrastructure/odx_formulas.json
// Just add an entry (no recompile needed)
{
  "IDE00193": { ... },
  "IDE00201": { ... },
  "IDE00202": { ... },
  "IDE00NEW": {
    "name": "New Measurement",
    "type": "LINEAR",
    "scale": 1.5,
    "offset": 10,
    "unit": "degC",
    "normalRange": { "min": -40, "max": 125 }
  }
}
```

The `copy:assets` script in `package.json` copies it to `dist/` at build time. ODXTranslator loads it at runtime.

### Adding a New Formula Type

```typescript
// packages/backend/src/infrastructure/odx_formula_schema.ts
// 1. Extend the discriminated Zod schema
const lookupFormulaSchema = z.object({
  type: z.literal('LOOKUP'),
  table: z.record(z.string()), // {did: 'label', ...}
  unit: z.string(),
  normalRange: z.tuple([z.number(), z.number()]).nullable()
})

const odxFormulaSchema = z.discriminatedUnion('type', [
  linearFormulaSchema,
  bitfieldFormulaSchema,
  lookupFormulaSchema // ← NEW
])

// 2. Add a strategy in odx_formula_strategies.ts
const strategies: Record<ODXFormulaType, FormulaStrategy> = {
  'LINEAR': new LinearStrategy(),
  'BITFIELD': new BitfieldStrategy(),
  'LOOKUP': new LookupStrategy() // ← NEW
}

// The TypeScript compiler rejects missing types (exhaustiveness)
// It will not compile until ALL types have a strategy
```

Advantage: **Compile-time exhaustiveness guaranteed** (no type gets forgotten).

---

## 🚌 UDS Protocol Handler — SPEC 0003 Pattern

### Reading a sensor (real endpoint)

```bash
# GET /api/sensors/:id/readings — full flow open→read→parse→close
curl http://localhost:3000/api/sensors/IDE00193/readings
# 200 → { "did": "IDE00193", "value": 12, "unit": "bar", "withinRange": true, "range": [5, 16] }
# With the current BLE stub: 503 (ConnectionError) — expected until the real transport
# Others: 400 malformed DID | 404 DID without mapping | 502 NRC (e.g. "Request Out Of Range") | 504 timeout
```

### Adding a new DID (2 steps, zero changes in UDSHandler)

```typescript
// 1. DID → 2 UDS bytes mapping
// packages/backend/src/infrastructure/did_codec.ts
export function defaultDidMap(): ReadonlyMap<string, Buffer> {
  return new Map([
    ['IDE00193', Buffer.from([0x00, 0x93])],
    ['IDE00201', Buffer.from([0x00, 0x01])],
    ['IDE00300', Buffer.from([0x03, 0x00])] // ← NEW
  ])
}
// 2. Its translation formula in infrastructure/odx_formulas.json (see ODX section above)
```

### Inversify 6 — NOT-injected constructor parameter

```typescript
// Every @injectable() class requires a decorator on EVERY constructor
// argument. For flat options (not bound to the container):
constructor(
  @inject(TYPES.DeviceConnector) private readonly connector: IDeviceConnector,
  @inject(TYPES.DidCodec) private readonly codec: DidCodec,
  @unmanaged() private readonly options: UDSHandlerOptions = DEFAULT_UDS_OPTIONS // ← @unmanaged + TS default
) {}

// And WATCH OUT for the circular import: decorated classes import TYPES from
// '@/di_types' (NOT '@/di_container') — the container imports those classes
// to bind them; the reverse import leaves TYPES undefined at decoration time.
```

---

## 📋 Spec Workflow Checklist

### Create SPEC
- [ ] Decide feature (S/M size, 1-2 days max)
- [ ] Check next available number: `ls specs/backlog/ | tail -1`
- [ ] Write `specs/backlog/[NNNN]_FEATURE_Name.md`
- [ ] Follow template in [CLAUDE.md](../CLAUDE.md) §5
- [ ] Save file
- [ ] Run `/prompt-score` on SPEC content
  - [ ] If ≥7/10 → Move to `specs/active/`
  - [ ] If <7/10 → Revise per suggestions

### Implement Feature
- [ ] Run `/orchestrate-feature Coche [NNNN]`
- [ ] Wait for 5 agents (Arch, Tests, Dev, Review, Docs) in parallel
- [ ] Retrospective runs last (mandatory)
- [ ] Review code + tests + docs
- [ ] Move SPEC to `specs/completed/`

### Verify
- [ ] `npm run test` passes
- [ ] `npm run type-check` passes
- [ ] `docs/index.html` updated
- [ ] `docs/PROJECT_METADATA.json` updated
- [ ] `docs/RETROSPECTIVE.md` has entry for this feature
- [ ] Ready to commit

---

## 🎨 3D Model — Vehicle3D Component (SPEC 0009)

### Optimizing a GLB with meshopt

```bash
npm install -g @gltf-transform/core @gltf-transform/extensions gltf-transform

# Compress: original.glb (45.83 MB) → optimized.glb (6.35 MB)
gltf-transform optimize --compress meshopt --texture-size 512 \
  Assets/2022_seat_ibiza_fr.glb \
  packages/mobile/assets/models/seat_ibiza_fr.glb
```

**Notes**: `--compress meshopt` applies geometric compression (typically 7x); `--texture-size 512` resizes textures to 512px max. The decoder (MeshoptDecoder) ships inside `three`, with no extra dependency.

### Metro Configuration for GLB

```js
// packages/mobile/metro.config.js (CREATE)
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push('glb', 'gltf', 'bin');

module.exports = config;
```

Without this, `require('...glb')` does not resolve and loading fails. Restart Metro with `--clear` after creating it.

### Mocking expo-gl in jest

```js
// packages/mobile/__mocks__/expo-gl.js (CREATE - global mock)
const React = require('react');
const { View } = require('react-native');

exports.GLView = (props) => React.createElement(View, { testID: props.testID });
```

Jest auto-discovers `__mocks__/` and applies it automatically. Vehicle3D mounts without a real GL: it stays in 'loading' → renders the placeholder + attribution (AC3 verified in tests).

### Three and other JSM modules

If `three/examples/jsm/*.js` fails on transform:

```js
// packages/mobile/jest.config.js (add to transformIgnorePatterns)
transformIgnorePatterns: [
  'node_modules/(?!(three|expo-.*)/)',
]
```

Or mock defensively:

```js
jest.mock('three/examples/jsm/loaders/GLTFLoader.js', () => ({ GLTFLoader: class {} }));
jest.mock('three/examples/jsm/libs/meshopt_decoder.module.js', () => ({ MeshoptDecoder: {} }));
```

### CC-BY-NC license of the model

The model (Ddiaz Design) requires:
- **Visible attribution** in the app: "Modelo 3D: Ddiaz Design (CC BY-NC)"
- **Non-commercial**: the app must be personal/open-source (no direct sales)

Failing to meet these conditions violates the license. Keep the credit in VehicleInfoCard.

---

## 🎯 Real-time Dashboard (SPEC 0006)

### Polling Interval

```typescript
// packages/mobile/src/screens/DashboardScreen.tsx
useAutoRefresh(refresh, 500, true)  // Poll every 500ms (configurable)
```

Change interval: edit the second parameter (milliseconds). Default 500ms was chosen for balance between responsiveness and server load; BLE stub endpoint gives 503 until real transport.

### Status Classification

```typescript
// packages/mobile/src/lib/sensor_status.ts
classifyReading(value, range)  // Returns 'OK' | 'Warning' | 'Error'

// Rules (RFC 3/RF5):
// Error:   value < 2 or > 25 (physical limits, always show alert)
// Warning: value outside range but inside [2,25] (show alert, warning color)
// OK:      value inside range (no alert)
```

### DID & Endpoint

The dashboard polls the main sensor (HVAC pressure):
```
GET /api/sensors/IDE00193/readings → SensorReadingResponseDTO
{ did, value, unit, withinRange, range: [min,max] }
```

See [API.md](#) §1 for full endpoint details. With BLE stub (expected): returns 503, dashboard shows "Desconectado" + Reconnect button (RF7). Manual retry via button calls `refresh()` immediately.

### Gauge, Chart, Alert Components

All 3 are pure SVG presentational components (in `packages/mobile/src/components/`) that receive data as props. SRP: no fetch, no side effects, no state.

- **Gauge.tsx** (svg): `<Gauge value={12.3} min={0} max={25} unit="bar" />` → rotates needle from -135° (min) through 0° (mid) to +135° (max)
- **LineChart.tsx** (svg): `<LineChart points={[12, 15, 18, ...]} min={0} max={25} />` → renders polyline scaled; needs ≥2 points to draw
- **AlertBanner.tsx**: `<AlertBanner visible={status !== 'OK'} message="..." severity={status} />` → null if !visible; red if 'Error', orange if 'Warning'

### useAutoRefresh Hook

Reusable polling pattern with anti-overlap guard:
```typescript
// Usage: useAutoRefresh(callback, intervalMs, enabled)
useAutoRefresh(refresh, 500, connected)  // Stop polling when disconnected
```

Latest-ref pattern (useRef for callback) + inFlight guard (prevents overlapping fetches if one is slow). Cleans up interval on unmount/disable. No memory leaks.

---

## 🌐 Web API Client Pattern (SPEC 0013 — api_client.js)

### Overview

`api_client.js` is a **reusable, vanilla JS HTTP transport module** for consuming `/api/devices` and other endpoints. It abstracts fetch boilerplate (timeout, error parsing, 204 safety) behind a clean API.

**Design principles**:
- Pure module (no DOM, no side-effects)
- Homogeneous error handling via `ApiError` class
- Testable with fetch mocks
- Reusable by 0014 (Telemetry), 0015 (Home views), and future features

### Basic Usage

```javascript
// Import from public/js/api_client.js
import { listDevices, createDevice, deleteDevice, reconnectDevice, ApiError } from './api_client.js'

// List all devices
try {
  const devices = await listDevices()  // GET /api/devices
  console.log(devices)  // [DeviceDTO, ...]
} catch (err) {
  if (err instanceof ApiError) {
    console.error(`HTTP ${err.status}: ${err.message}`)
    // err.body = parsed response body (if available)
  }
}

// Create new device
try {
  const device = await createDevice({ address: 'AA:BB:CC', name: 'Vgate', type: 'BLE' })
  // → POST /api/devices with Content-Type: application/json
  console.log(device)  // DeviceDTO
} catch (err) {
  if (err.status === 400) console.error('Invalid payload')
}

// Reconnect device by id
try {
  const updated = await reconnectDevice('d1')
  // → POST /api/devices/d1/reconnect
  console.log(updated.status)  // 'connected'
} catch (err) {
  if (err.status === 404) console.error('Device not found')
}

// Delete device
try {
  await deleteDevice('d1')  // → DELETE /api/devices/d1 (204 No Content)
  console.log('Deleted successfully')
} catch (err) {
  // ...
}

// Set favorite flag
try {
  const device = await setFavorite('d1', true)
  // → PUT /api/devices/d1 with body { isFavorite: true }
} catch (err) {
  // ...
}
```

### All Methods

| Method | Endpoint | HTTP | Returns | Throws |
|--------|----------|------|---------|--------|
| `listDevices()` | `/api/devices` | GET | `DeviceDTO[]` | `ApiError` (status, message, body) |
| `createDevice(payload)` | `/api/devices` | POST | `DeviceDTO` | `ApiError` |
| `getDevice(id)` | `/api/devices/:id` | GET | `DeviceDTO` | `ApiError` (404 if not found) |
| `updateDevice(id, patch)` | `/api/devices/:id` | PUT | `DeviceDTO` | `ApiError` |
| `deleteDevice(id)` | `/api/devices/:id` | DELETE | `undefined` | `ApiError` (204 safely handled) |
| `reconnectDevice(id)` | `/api/devices/:id/reconnect` | POST | `DeviceDTO` | `ApiError` |
| `reconnectAll()` | `/api/devices/reconnect` | POST | `DeviceDTO` | `ApiError` |
| `setFavorite(id, isFavorite)` | `/api/devices/:id` | PUT | `DeviceDTO` | `ApiError` |

### Error Handling

`ApiError` wraps all failure paths (HTTP ≥400, network errors, timeouts):

```javascript
class ApiError extends Error {
  constructor(status, message, body) {
    this.name = 'ApiError'
    this.status = number  // HTTP status (or 0 for network error)
    this.message = string // Human-readable ("not found", "HTTP 500", etc)
    this.body = any       // Parsed response body (if available)
  }
}

// Examples:
// ApiError(404, "Device not found", { message: "Device not found" })
// ApiError(500, "HTTP 500", undefined)  // No JSON body from server
// ApiError(0, "Network error", undefined)  // Fetch rejected (timeout/offline)
```

**Usage pattern**:
```javascript
try {
  const device = await getDevice('bad-id')
} catch (err) {
  if (err instanceof ApiError) {
    if (err.status === 404) console.error('Not found')
    else if (err.status === 0) console.error('Network/timeout')
    else console.error(`Server error: ${err.message}`)
  }
}
```

### Transport Features

- **Timeout**: 10s default (AbortController) — if server doesn't respond, throws `ApiError(0, "Network error")`
- **204 safety**: `deleteDevice` returns `undefined` (never calls `res.json()` on 204)
- **Content-Type**: Automatically set to `application/json` for POST/PUT
- **Error message fallback**: If response body has no `.message` field, uses `"HTTP <status>"`

### Testing

Module is testable with fetch mocks (jsdom, Node):

```javascript
// Mock fetch globally
global.fetch = jest.fn()

// Test: successful request
global.fetch.mockResolvedValue({
  ok: true,
  status: 200,
  json: async () => [{ id: 'd1', name: 'Vgate', ... }]
})
const devices = await listDevices()
expect(devices).toEqual([...])
expect(global.fetch).toHaveBeenCalledWith('/api/devices', expect.any(Object))

// Test: 404 error
global.fetch.mockResolvedValue({
  ok: false,
  status: 404,
  json: async () => ({ message: 'not found' })
})
await expect(getDevice('bad')).rejects.toBeInstanceOf(ApiError)

// Test: network error
global.fetch.mockRejectedValue(new TypeError('failed to fetch'))
await expect(listDevices()).rejects.toBeInstanceOf(ApiError)
```

See `tests/unit/web_api_client.test.ts` for complete test suite (9 tests covering all methods + error paths).

---

## 🌐 Device Management CRUD by ID (SPEC 0005)

### List all devices (already in 0002)
```bash
curl http://localhost:3000/api/devices
# 200 → [DeviceDTO, ...]  (ordered by lastConnected DESC)
```

### Get device by id
```bash
curl http://localhost:3000/api/devices/550e8400-e29b-41d4-a716-446655440000
# 200 → DeviceDTO | 404 DeviceNotFoundError
```

### Update device (name and/or isFavorite)
```bash
curl -X PUT http://localhost:3000/api/devices/550e8400-e29b-41d4-a716-446655440000 \
  -H "Content-Type: application/json" \
  -d '{"name": "My Device", "isFavorite": true}'
# 200 → DeviceDTO | 400 InvalidPayload | 404 NotFound
```

### Delete device
```bash
curl -X DELETE http://localhost:3000/api/devices/550e8400-e29b-41d4-a716-446655440000
# 204 No Content | 404 NotFound
```

### Reconnect to device (by id)
```bash
curl -X POST http://localhost:3000/api/devices/550e8400-e29b-41d4-a716-446655440000/reconnect
# 200 → DeviceDTO (lastConnected updated) | 404 NotFound
```

| Operation | Endpoint | Method | Status | SPEC |
|-----------|----------|--------|--------|------|
| List | `/api/devices` | GET | ✅ | 0002 |
| Get | `/api/devices/:id` | GET | ✅ | 0005 |
| Create | `/api/devices` | POST | ✅ | 0002 |
| Update | `/api/devices/:id` | PUT | ✅ | 0005 |
| Delete | `/api/devices/:id` | DELETE | ✅ | 0005 |
| Reconnect (address) | `/api/devices/reconnect` | POST | ✅ | 0002 |
| Reconnect (id) | `/api/devices/:id/reconnect` | POST | ✅ | 0005 |

---

## 🏗️ Architecture Patterns

### Dependency Injection (DI) with Inversify

DI is **critical** in Coche. It lets you swap adapters without touching services.

#### Registering Dependencies

```typescript
// src/di_container.ts
import { Container } from 'inversify'
import { IDeviceConnector } from '@/core/interfaces'
import { BLEConnection } from '@/infrastructure'

const container = new Container()

// ✅ CORRECT: Register interface → implementation
container.bind<IDeviceConnector>('DeviceConnector')
  .to(BLEConnection)
  .inSingletonScope()  // Reuse instance

// ❌ INCORRECT: Registering the class directly
// container.bind(BLEConnection).toSelf()
```

#### Injecting into Services

```typescript
// src/application/services/scan_service.ts
import { injectable, inject } from 'inversify'
import { IDeviceConnector } from '@/core/interfaces'

@injectable()
export class ScanService {
  constructor(
    @inject('DeviceConnector') private connector: IDeviceConnector
  ) {}

  async scan(address: string): Promise<void> {
    await this.connector.connect(address)
    // Not hardcoded: BLEConnection is interchangeable
  }
}

// ❌ INCORRECT: Hardcoding
// private connector = new BLEConnection()
```

#### Using in the API

```typescript
// src/api/routes/devices.ts
import { container } from '@/di_container'
import { ScanService } from '@/application/services'

const scanService = container.get<ScanService>(ScanService)

router.post('/scan', async (req, res) => {
  await scanService.scan(req.body.address)
  res.json({ success: true })
})
```

### Adding a New Adapter (BLE, Serial, WiFi)

```typescript
// Step 1: Define interface (if it does not exist)
// src/core/interfaces/device_connector.ts
export interface IDeviceConnector {
  connect(address: string): Promise<void>
  disconnect(): Promise<void>
  send(data: Buffer): Promise<Buffer>
}

// Step 2: Implement adapter
// src/infrastructure/wifi_connection.ts
import { injectable } from 'inversify'
import { IDeviceConnector } from '@/core/interfaces'

@injectable()
export class WiFiConnection implements IDeviceConnector {
  async connect(address: string): Promise<void> {
    // WebSocket connection
  }
  async disconnect(): Promise<void> { }
  async send(data: Buffer): Promise<Buffer> { }
}

// Step 3: Register in DI container
// src/di_container.ts
container.bind<IDeviceConnector>('DeviceConnector')
  .to(WiFiConnection)  // ← Only this changes
  .inSingletonScope()

// ✅ ScanService works WITHOUT changes
```

### Registering Multiple Implementations (Named Bindings)

```typescript
// src/di_container.ts
container.bind<IDeviceConnector>('DeviceConnector')
  .to(BLEConnection)
  .whenTargetNamed('ble')

container.bind<IDeviceConnector>('DeviceConnector')
  .to(SerialConnection)
  .whenTargetNamed('serial')

container.bind<IDeviceConnector>('DeviceConnector')
  .to(WiFiConnection)
  .whenTargetNamed('wifi')

// In a service
export class ScanService {
  constructor(
    @inject('DeviceConnector')
    @named('ble')
    private bleConnector: IDeviceConnector,
    
    @inject('DeviceConnector')
    @named('serial')
    private serialConnector: IDeviceConnector
  ) {}
}
```

### Factory Pattern for Dynamic Adapter Selection

```typescript
// src/infrastructure/adapter_factory.ts
import { injectable, inject } from 'inversify'
import { Container } from 'inversify'
import { IDeviceConnector } from '@/core/interfaces'

@injectable()
export class ConnectorFactory {
  constructor(@inject(Container) private container: Container) {}

  getConnector(type: 'ble' | 'serial' | 'wifi'): IDeviceConnector {
    return this.container.getNamed<IDeviceConnector>(
      'DeviceConnector',
      type
    )
  }
}

// Use in a service
export class ScanService {
  constructor(private factory: ConnectorFactory) {}
  
  async scan(deviceType: string, address: string) {
    const connector = this.factory.getConnector(deviceType)
    await connector.connect(address)
  }
}
```

### BLE Device Scanning (SPEC 0002 Pattern)

The `BLEScanner` service discovers and connects to Vgate iCar Pro devices via `react-native-ble-plx`:

```typescript
// packages/mobile/src/services/ble_scanner.ts
import { BleManager } from 'react-native-ble-plx'
import { useDeviceStore } from '@/store/device_store'

export class BLEScanner {
  private bleManager = new BleManager()
  private store = useDeviceStore()

  async scanDevices(): Promise<ScannedDevice[]> {
    const devices: ScannedDevice[] = []

    await this.bleManager.startDeviceScan(
      null,
      { allowDuplicates: false },
      (error, scannedDevice) => {
        if (error) throw error
        // Filter by "Vgate" prefix
        if (scannedDevice.name?.includes('Vgate')) {
          devices.push({
            id: scannedDevice.id,
            name: scannedDevice.name,
            address: scannedDevice.id, // MAC address
            rssi: scannedDevice.rssi,
            strength: this.calculateStrength(scannedDevice.rssi)
          })
        }
      }
    )

    // Stop after 30 seconds
    setTimeout(() => this.bleManager.stopDeviceScan(), 30000)

    return devices
  }

  async connect(deviceId: string): Promise<void> {
    this.store.setConnecting(true)
    try {
      const device = await this.bleManager.connectToDevice(deviceId, {
        timeout: 10000 // 10 seconds timeout
      })
      await device.discoverAllServicesAndCharacteristics()
      this.store.setConnecting(false)
      
      // Save to backend
      await saveDeviceToBackend(device)
    } catch (error) {
      this.store.setConnecting(false)
      throw error
    }
  }

  private calculateStrength(rssi: number): 'Weak' | 'Fair' | 'Good' | 'Excellent' {
    if (rssi > -50) return 'Excellent'
    if (rssi > -70) return 'Good'
    if (rssi > -85) return 'Fair'
    return 'Weak'
  }
}

// Usage in screen
const scanner = new BLEScanner()

async function handleScan() {
  const devices = await scanner.scanDevices()
  store.setDevices(devices)
}

async function handleConnect(deviceId: string) {
  await scanner.connect(deviceId)
  // Device now saved in DB + state updated
}
```

### Creating a Service (Business Logic)

```typescript
// src/application/services/my_service.ts
import { inject, injectable } from 'inversify'
import { IDeviceConnector } from '@/core/interfaces'

@injectable()
export class MyService {
  constructor(
    @inject('DeviceConnector') private connector: IDeviceConnector
  ) {}

  async doSomething(): Promise<void> {
    await this.connector.connect('XX:XX:XX:XX:XX:XX')
    // ... logic
  }
}

// Register in DI container
container.bind<MyService>(MyService).toSelf()
```

### Writing a Unit Test

```typescript
// tests/unit/my_service.test.ts
import { MyService } from '@/application/services'
import { IDeviceConnector } from '@/core/interfaces'

describe('MyService', () => {
  let service: MyService
  let mockConnector: Partial<IDeviceConnector>

  beforeEach(() => {
    mockConnector = {
      connect: jest.fn().mockResolvedValue(undefined),
      disconnect: jest.fn().mockResolvedValue(undefined),
      send: jest.fn().mockResolvedValue(Buffer.from([0x50, 0x03]))
    }
    service = new MyService(mockConnector as IDeviceConnector)
  })

  it('should connect device', async () => {
    await service.doSomething()
    expect(mockConnector.connect).toHaveBeenCalled()
  })
})
```

### Adding a Route (API Endpoint)

```typescript
// src/api/routes/my_route.ts
import express from 'express'
import { container } from '@/di_container'
import { MyService } from '@/application/services'

const router = express.Router()
const myService = container.get<MyService>(MyService)

router.get('/my-endpoint', async (req, res) => {
  try {
    const result = await myService.doSomething()
    res.json({ success: true, data: result })
  } catch (error) {
    res.status(500).json({ error: error.message })
  }
})

export default router
```

---

## 📱 Mobile (React Native) Patterns

### Creating a Screen

```typescript
// src/screens/MyScreen.tsx
import React, { useEffect, useState } from 'react'
import { View, Text } from 'react-native'

export function MyScreen(): JSX.Element {
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    // Side effects
  }, [])

  return (
    <View>
      <Text>My Screen</Text>
    </View>
  )
}
```

### Using Store (Zustand)

```typescript
// src/store/device_store.ts
import { create } from 'zustand'

export const useDeviceStore = create((set) => ({
  connected: false,
  device: null,
  setConnected: (state: boolean) => set({ connected: state }),
  setDevice: (device: Device) => set({ device })
}))

// In component
function MyComponent() {
  const { connected } = useDeviceStore()
  return <Text>{connected ? 'Connected' : 'Disconnected'}</Text>
}
```

---

## 🧪 Testing Checklist

- [ ] Unit tests for domain logic (core/)
- [ ] Integration tests for adapters (infrastructure/)
- [ ] API endpoint tests (api/)
- [ ] Mock external dependencies (BLE, DB)
- [ ] Happy path + error cases
- [ ] Edge cases (null, empty, timeout)
- [ ] Coverage > 80%

---

## 🐛 Debugging Tips

### Backend Logging
```typescript
import winston from 'winston'
const logger = winston.createLogger({...})

logger.info('Something happened', { context: { deviceId } })
logger.error('Error occurred', error)
```

### Check Database
```bash
# Via pgAdmin: http://localhost:5050
# Or psql cli:
psql -U coche_user -d coche -h localhost
\dt  # List tables
SELECT * FROM devices;
```

### BLE Connection Issues
```typescript
// Check device logs
adb logcat | grep -i ble
```

---

## 📦 Publishing / Deployment

### Docker (Backend)
```bash
docker build -f packages/backend/Dockerfile -t coche-backend .
docker run -p 3000:3000 -e DATABASE_URL=... coche-backend
```

### APK (Mobile)
```bash
cd packages/mobile
eas build --platform android --wait  # Cloud build
# Download .apk and install on device
adb install -r coche-app.apk
```

---

## 🔗 Quick Links

- [CLAUDE.md](../CLAUDE.md) — Project methodology
- [PROJECT_DEFINITION.md](../PROJECT_DEFINITION.md) — Tech stack
- [AGENTS.md](../AGENTS.md) — Agent prompts
- [KNOWLEDGE_MAP.md](./KNOWLEDGE_MAP.md) — Q&A index
- [DEPENDENCY_MATRIX.md](./DEPENDENCY_MATRIX.md) — SPEC deps

---

### Local SQLite Persistence (SPEC 0007)
```typescript
// Seed history on mount + persist each reading
import { useSensorHistory } from '@/hooks/useSensorHistory';
const { initialHistory, persist } = useSensorHistory(); // bootstrap: init DB, load 7d history, cleanup old

// In refresh callback:
persist(reading); // fire-and-forget, never blocks UI or sets connected=false

// Functions (testable, pure):
import { isExpired, cutoffMs, toValues, RETENTION_DAYS } from '@/lib/reading_retention';
const cutoff = cutoffMs(Date.now()); // 7 days ago in epoch-ms
const expired = isExpired(timestamp, Date.now()); // true if older than 7d

// Storage API (wrapper over expo-sqlite):
import { initDatabase, insertReading, getRecentReadings, deleteOlderThan } from '@/services/storage';
// (All async, rejected on error; consumed with try/catch; fire-and-forget in UI)
```

**Key points**:
- **expo-sqlite** (not sqlite3 or TypeORM — mobile native)
- **Retention**: 7 days (`RETENTION_DAYS`), cleanup on app startup
- **Robustness** (AC4): all storage errors logged, never crash, degrade to memory-only
- **Sync to backend** (RF4): DEFERRED — requires an ingestion endpoint (future SPEC)

---

---

### Home Screen & Navigation (SPEC 0008)

```typescript
// Add a sensor to the menu
import { SENSOR_CATALOG } from '@/lib/sensor_catalog';
// Edit SENSOR_CATALOG in lib/sensor_catalog.ts:
const SENSOR_CATALOG: readonly SensorCatalogEntry[] = [
  { did: 'IDE00193', name: 'Presión Refrigerante HVAC', unit: 'bar', kind: 'LINEAR', min: 5, max: 16 },
  { did: 'IDE00201', name: 'Corriente N280 Compresor', unit: 'mA', kind: 'LINEAR', min: 0, max: 300 },
  { did: 'IDE00202', name: 'Estado Activación Compresor', unit: 'boolean', kind: 'BITFIELD' },
  // { did: 'IDE00NEW', name: 'New Sensor', unit: 'unit', kind: 'LINEAR', min: 0, max: 100 } // Add here
]

// Navigate to a sensor's dashboard
const handleSelect = (entry: SensorCatalogEntry) => {
  navigation.navigate('Dashboard', { sensor: entry }); // Route param → DashboardScreen receives sensor
};

// Render dashboard based on sensor type
if (sensor.kind === 'LINEAR') {
  // Gauge(min/max from sensor) + LineChart + AlertBanner
} else if (sensor.kind === 'BITFIELD') {
  // BooleanIndicator(value) — ON/OFF only
}

// 3D model (deferred to SPEC 0009)
// VehicleInfoCard shows placeholder: "Modelo 3D — próximamente" ("3D model — coming soon")
// Requires expo-gl + expo-three + .glb asset for real 3D
```

**Key points**:
- **React Navigation native stack** (D1): Home (initial) → Dashboard(sensor)
- **Catalog in mobile** (D2): constant SENSOR_CATALOG, no network, offline-first
- **3D placeholder** (D3): deferred to SPEC 0009 (needs expo-gl + asset)
- **Dashboard parametrized** (D4): sensor prop (tests) + route params (nav), default IDE00193
- **Linear/Bitfield branches** (D5/D6): sensor.kind determines render path
- **classifyReading for LINEAR only** (D7): BITFIELD skips alert classification

**Mock for react-native-safe-area-context in tests:**
```typescript
jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default
);
```

**Test patterns:**
```typescript
// Direct props (preferred for component tests)
render(<DashboardScreen sensor={SENSOR_CATALOG[1]} />); // LINEAR mA

// Navigation stack wrapper (for App integration test)
render(
  <SafeAreaProvider>
    <NavigationContainer>
      <RootNavigator />
    </NavigationContainer>
  </SafeAreaProvider>
);
```

---

**Last Updated**: 2026-07-07 (SPEC 0013: Devices UI + api_client.js)  
**Updated by**: Docs Agent (after each orchestration)
