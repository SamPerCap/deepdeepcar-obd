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

> **⚠️ Windows/Git Bash gap (confirmado en retrospectivas de SPEC 0001 y 0002)**: `npx jest` invocado desde la raíz del monorepo (o incluso `yarn test:backend`/`yarn test:mobile` en algunos shells) puede fallar con
> `Cannot find module '...\node_modules\node_modules\jest\bin\jest.js'` por un problema de resolución del shim `.bin/jest` en Windows/Git Bash, aunque el código y los tests sean correctos.
> **Comando verificado que sí funciona** (invocación directa del binario, evita el shim):
> ```bash
> cd packages/backend && ../../node_modules/.bin/jest.cmd --silent
> cd packages/mobile  && ../../node_modules/.bin/jest.cmd --silent
> ```
> Usa esto para verificar tests de forma fiable en este entorno antes de asumir que un fallo de `npx jest`/`yarn test` es un fallo real de código.

> **⚠️ `yarn` no está en el PATH (añadido tras SPEC 0006) — SUPERADO por la decisión de 2026-07-11**: ni el Bash tool ni PowerShell tenían `yarn` directo en este entorno, y `corepack enable` tampoco funciona sin permisos de administrador (confirmado en dos máquinas distintas). Por eso el proyecto adoptó **npm** como gestor oficial (ver cabecera de `CLAUDE.md`) — ya no hace falta instalar/activar yarn para nada.

> **⚠️ Tests de hooks async + fake timers (añadido tras SPEC 0006)**: si un hook hace `await` dentro de un tick de `setInterval`/`setTimeout` (ej. un guard `inFlight` que se resetea en un `finally` async), usa **`await jest.advanceTimersByTimeAsync(ms)`** (no `advanceTimersByTime` síncrono) para que se drenen los microtasks entre ticks — si no, el 2º tick puede ver el estado async previo sin resolver. No es bug de producción (con timers reales el microtask siempre se drena); es un requisito del test.

> **⚠️ `jest.mock()` hoisting — solo variables `mock*` en la factory (añadido tras SPEC 0007)**: `jest.mock('modulo', factory)` se hoistea al top del archivo, así que la factory **NO puede referenciar variables de módulo** salvo que su nombre empiece por `mock` (allowlist de jest). Si necesitas estado compartido para un mock (ej. capturar SQL ejecutado, forzar un error), nómbralo `mockExecCalls`, `mockFailNext`, etc. — si no, falla con `The module factory of jest.mock() is not allowed to reference any out-of-scope variables`.

> **⚠️ `coverageThreshold` global 80% (mobile) — cubre wrappers de módulos nativos (añadido tras SPEC 0007)**: jest mobile tiene un umbral de cobertura del 80%. Al añadir un servicio que envuelve un módulo nativo (ej. `storage.ts` sobre `expo-sqlite`), hay que testearlo con un **mock del módulo nativo** (no solo las funciones puras), o la suite falla por cobertura aunque todos los tests pasen. Mantén la lógica testeable en funciones puras `lib/` y mockea solo el wrapper.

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

### Iterar protocolos SIN dongle (SPEC 0010 — replay harness)
```bash
# Arranca el backend con el conector de replay: el pipeline HTTP→UDS→ODX
# devuelve valores deterministas guionizados (no 503), ideal para iterar.
cd packages/backend
# PowerShell:  $env:DEVICE_CONNECTOR='replay'; npm run dev
# Git Bash:    DEVICE_CONNECTOR=replay <arranque del backend>
curl http://localhost:3000/api/sensors/IDE00193/readings
# → 200 { did:'IDE00193', value:12, unit:'bar', withinRange:true, range:[5,16] }
# Datos por DID en src/infrastructure/replay_seed.ts (edita ahí para probar valores).
# Sin DEVICE_CONNECTOR (o =ble) → conector BLE real (hoy stub → 503).
```

### ELM327 Codec & Transport (SPEC 0011 — core-delivered, hardware deferred)

**Estado**: Núcleo determinístico completado (codec + connector logic + 36 tests, 100% coverage). Transporte noble BLE + hardware validation diferidos.

```typescript
// El codec ELM327 traduce bytes UDS ↔ comandos/respuestas ASCII-hex
// Archivo: packages/backend/src/infrastructure/ble/elm327_codec.ts

import { elm327Encode, elm327Decode } from '@/infrastructure/ble/elm327_codec'

// Ejemplo: UDSHandler quiere enviar [0x22, 0x00, 0x93] (ReadDataByIdentifier para IDE00193)
const udsBytes = Buffer.from([0x22, 0x00, 0x93])

// Encode: genera secuencia de comandos ELM327
const commands = elm327Encode(udsBytes)
// → ["ATZ", "ATE0", "ATSP6", "ATSH 7E8", "2200 93"]

// El BleBytePipe (mockable interface) los envía al dongle y acumula respuestas:
// "7E8 03 62 00 93 0C" (hex ASCII)

// Decode: traduce de vuelta a bytes UDS
const responseBytes = elm327Decode("7E8 03 62 00 93 0C")
// → Buffer([0x62, 0x00, 0x93, 0x0C]) — respuesta lista para UDSHandler

// Elm327DeviceConnector orquesta todo esto (connect, init ELM327, send, decode):
import { Elm327DeviceConnector } from '@/infrastructure/ble/elm327_device_connector'

const connector = new Elm327DeviceConnector(mockBleBytePipe) // mockBleBytePipe para tests
await connector.connect('00:11:22:33:44:55')  // Vgate MAC
const response = await connector.send(udsBytes)  // Retorna Buffer decodificado
```

**Tests (36 total, 100% coverage)**:
- `elm327_codec.test.ts` (19): encode/decode con múltiples casos, edge cases
- `elm327_device_connector.test.ts` (17): init, send, disconnect, timeouts, errores

**Próximo**:
- Sesión hardware: impl. BleBytePipe concreto con `@abandonware/noble`
- Binding en DI: `DEVICE_CONNECTOR=ble` → Elm327DeviceConnector
- CA1/CA2 manual: lectura real del Vgate, estabilidad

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

### Obtener el Parser vía DI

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
      isInRange: sensorValue.isWithinRange(), // método, no propiedad
      normalRange: sensorValue.normalRange // [min, max] tupla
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

### Agregar un Nuevo DID (Fórmula)

```json
// packages/backend/src/infrastructure/odx_formulas.json
// Simplemente agregar entrada (no necesita recompile)
{
  "IDE00193": { ... },
  "IDE00201": { ... },
  "IDE00202": { ... },
  "IDE00NEW": {
    "name": "Nueva Medida",
    "type": "LINEAR",
    "scale": 1.5,
    "offset": 10,
    "unit": "degC",
    "normalRange": { "min": -40, "max": 125 }
  }
}
```

El `copy:assets` script en `package.json` lo copia a `dist/` en el build. ODXTranslator lo carga en runtime.

### Agregar un Nuevo Tipo de Fórmula

```typescript
// packages/backend/src/infrastructure/odx_formula_schema.ts
// 1. Extender el esquema Zod discriminado
const lookupFormulaSchema = z.object({
  type: z.literal('LOOKUP'),
  table: z.record(z.string()), // {did: 'label', ...}
  unit: z.string(),
  normalRange: z.tuple([z.number(), z.number()]).nullable()
})

const odxFormulaSchema = z.discriminatedUnion('type', [
  linearFormulaSchema,
  bitfieldFormulaSchema,
  lookupFormulaSchema // ← NUEVO
])

// 2. Agregar estrategia en odx_formula_strategies.ts
const strategies: Record<ODXFormulaType, FormulaStrategy> = {
  'LINEAR': new LinearStrategy(),
  'BITFIELD': new BitfieldStrategy(),
  'LOOKUP': new LookupStrategy() // ← NUEVO
}

// El compilador TypeScript rechaza tipos faltantes (exhaustividad)
// No compila hasta que ALL tipos tengan estrategia
```

Ventaja: **Exhaustividad garantizada en compile-time** (no se olvida un tipo).

---

## 🚌 UDS Protocol Handler — SPEC 0003 Pattern

### Leer un sensor (endpoint real)

```bash
# GET /api/sensors/:id/readings — flujo completo open→read→parse→close
curl http://localhost:3000/api/sensors/IDE00193/readings
# 200 → { "did": "IDE00193", "value": 12, "unit": "bar", "withinRange": true, "range": [5, 16] }
# Con el BLE stub actual: 503 (ConnectionError) — esperado hasta el transporte real
# Otros: 400 DID malformado | 404 DID sin mapeo | 502 NRC (ej. "Request Out Of Range") | 504 timeout
```

### Agregar un DID nuevo (2 pasos, cero cambios en UDSHandler)

```typescript
// 1. Mapeo DID → 2 bytes UDS
// packages/backend/src/infrastructure/did_codec.ts
export function defaultDidMap(): ReadonlyMap<string, Buffer> {
  return new Map([
    ['IDE00193', Buffer.from([0x00, 0x93])],
    ['IDE00201', Buffer.from([0x00, 0x01])],
    ['IDE00300', Buffer.from([0x03, 0x00])] // ← NUEVO
  ])
}
// 2. Su fórmula de traducción en infrastructure/odx_formulas.json (ver sección ODX arriba)
```

### Inversify 6 — parámetro de constructor NO inyectado

```typescript
// Toda clase @injectable() exige un decorador en CADA argumento del
// constructor. Para opciones planas (no bindeadas al container):
constructor(
  @inject(TYPES.DeviceConnector) private readonly connector: IDeviceConnector,
  @inject(TYPES.DidCodec) private readonly codec: DidCodec,
  @unmanaged() private readonly options: UDSHandlerOptions = DEFAULT_UDS_OPTIONS // ← @unmanaged + default TS
) {}

// Y OJO al import circular: las clases decoradas importan TYPES desde
// '@/di_types' (NO '@/di_container') — el container importa esas clases
// para bindearlas; el import inverso deja TYPES undefined al decorar.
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

## 🎨 Modelo 3D — Vehicle3D Component (SPEC 0009)

### Optimizar un GLB con meshopt

```bash
npm install -g @gltf-transform/core @gltf-transform/extensions gltf-transform

# Comprimir: original.glb (45.83 MB) → optimized.glb (6.35 MB)
gltf-transform optimize --compress meshopt --texture-size 512 \
  Assets/2022_seat_ibiza_fr.glb \
  packages/mobile/assets/models/seat_ibiza_fr.glb
```

**Notas**: `--compress meshopt` aplica compresión geométrica (7x típico); `--texture-size 512` redimensiona texturas a 512px max. El decoder (MeshoptDecoder) viene dentro de `three`, sin dependencia extra.

### Metro Configuration para GLB

```js
// packages/mobile/metro.config.js (CREATE)
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push('glb', 'gltf', 'bin');

module.exports = config;
```

Sin esto, `require('...glb')` no resuelve y la carga falla. Reinicia Metro con `--clear` tras crear.

### Mockear expo-gl en jest

```js
// packages/mobile/__mocks__/expo-gl.js (CREATE - global mock)
const React = require('react');
const { View } = require('react-native');

exports.GLView = (props) => React.createElement(View, { testID: props.testID });
```

Jest auto-descubre `__mocks__/` y lo aplica automáticamente. Vehicle3D monta sin GL real: queda en 'loading' → renderiza placeholder+atribución (CA3 verificada en tests).

### Tres y otros JSM modules

Si `three/examples/jsm/*.js` falla en transform:

```js
// packages/mobile/jest.config.js (add to transformIgnorePatterns)
transformIgnorePatterns: [
  'node_modules/(?!(three|expo-.*)/)',
]
```

O mockea defensivamente:

```js
jest.mock('three/examples/jsm/loaders/GLTFLoader.js', () => ({ GLTFLoader: class {} }));
jest.mock('three/examples/jsm/libs/meshopt_decoder.module.js', () => ({ MeshoptDecoder: {} }));
```

### Licencia CC-BY-NC del modelo

El modelo (Ddiaz Design) requiere:
- **Atribución visible** en la app: "Modelo 3D: Ddiaz Design (CC BY-NC)"
- **No comercial**: la app debe ser personal/open-source (no venta directa)

Incumplir estas condiciones incumple la licencia. Mantén el crédito en VehicleInfoCard.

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
- Testeable with fetch mocks
- Reutilizable by 0014 (Telemetry), 0015 (Home views), and future features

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

Module is testeable with fetch mocks (jsdom, Node):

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

DI es **crítico** en Coche. Permite cambiar adaptadores sin tocar servicios.

#### Registrar Dependencias

```typescript
// src/di_container.ts
import { Container } from 'inversify'
import { IDeviceConnector } from '@/core/interfaces'
import { BLEConnection } from '@/infrastructure'

const container = new Container()

// ✅ CORRECTO: Registrar interfaz → implementación
container.bind<IDeviceConnector>('DeviceConnector')
  .to(BLEConnection)
  .inSingletonScope()  // Reutilizar instancia

// ❌ INCORRECTO: Registrar directamente la clase
// container.bind(BLEConnection).toSelf()
```

#### Inyectar en Servicios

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
    // No hardcodeado: BLEConnection es intercambiable
  }
}

// ❌ INCORRECTO: Hardcoding
// private connector = new BLEConnection()
```

#### Usar en API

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
// Step 1: Define interface (si no existe)
// src/core/interfaces/device_connector.ts
export interface IDeviceConnector {
  connect(address: string): Promise<void>
  disconnect(): Promise<void>
  send(data: Buffer): Promise<Buffer>
}

// Step 2: Implementar adapter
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

// Step 3: Registrar en DI container
// src/di_container.ts
container.bind<IDeviceConnector>('DeviceConnector')
  .to(WiFiConnection)  // ← Solo cambia esto
  .inSingletonScope()

// ✅ ScanService funciona SIN cambios
```

### Registrar Múltiples Implementaciones (Named Bindings)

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

// En servicio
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

// Usar en servicio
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

// Functions (testeable, pure):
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
- **Robustness** (CA4): all storage errors logged, never crash, degrade to memory-only
- **Sync to backend** (RF4): DEFERRED — requires ingesta endpoint (future SPEC)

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
// VehicleInfoCard shows placeholder: "Modelo 3D — próximamente"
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
**Updated by**: Agente Docs (after each orchestration)
