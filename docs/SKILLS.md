# Coche — Reusable Skills & Patterns

## 1️⃣ BLE Device Discovery & Connection (from SPEC 0002)

### When to Use
- Scanning for BLE devices
- Pairing with a device
- Auto-reconnection to saved devices
- Managing device list with persistence

### Architecture Pattern

```
┌─── Mobile Frontend ───┐
│  DevicesScreen.tsx    │
│  (UI list, buttons)   │
└──────────────┬────────┘
               │
┌──────────────▼────────────┐
│  BLEScanner (service)     │
│  • scan()                 │
│  • connect(address)       │
│  • disconnect()           │
└──────────────┬────────────┘
               │
┌──────────────▼──────────────────┐
│  DeviceStore (Zustand)          │
│  • devices: Device[]            │
│  • selectedDevice: Device | null│
│  • isConnecting: boolean        │
└──────────────┬──────────────────┘
               │
┌──────────────▼────────────────────┐
│  Backend API                      │
│  POST /devices (save)             │
│  GET /devices (list)              │
└──────────────┬────────────────────┘
               │
┌──────────────▼────────────────────┐
│  DeviceRepository (TypeORM)       │
│  • save(device)                   │
│  • findAll()                      │
│  • findByAddress(mac)             │
└───────────────────────────────────┘
```

### Files to Copy/Adapt

**Mobile**:
```
packages/mobile/src/
├── services/BLEScanner.ts
├── store/DeviceStore.ts
├── screens/DevicesScreen.tsx
├── hooks/useConnection.ts
└── components/BLEConnectionWidget.tsx
```

**Backend**:
```
packages/backend/src/
├── core/entities/Device.ts
├── core/value_objects/BLEAddress.ts
├── infrastructure/repositories/DeviceRepository.ts
├── application/services/DeviceService.ts
└── api/routes/devices.ts
```

### Key Implementation Details

**BLEScanner Service**:
```typescript
// Scan for 30 seconds, filter "Vgate"
async scan(): Promise<Device[]>

// Connect with 10s timeout
async connect(address: string): Promise<void>

// Graceful disconnect
async disconnect(): Promise<void>

// Emit device events
on('deviceFound', (device) => {...})
on('connected', () => {...})
on('disconnected', () => {...})
```

**DeviceStore (Zustand)**:
```typescript
{
  devices: Device[],
  selectedDevice: Device | null,
  isConnecting: boolean,
  addDevice: (device) => void,
  selectDevice: (device) => void,
  updateConnectionStatus: (bool) => void,
  clearDevices: () => void
}
```

**Backend DeviceService**:
```typescript
// Register a new device (save to DB)
async register(address: string, name: string): Promise<Device>

// Fetch all saved devices (ordered by lastConnected DESC)
async getAllDevices(): Promise<Device[]>

// Update lastConnected timestamp on reconnect
async recordConnection(deviceId: string): Promise<void>

// Delete a device
async delete(deviceId: string): Promise<void>
```

### Tests to Include

**Mobile (Jest + React Native)**:
```
BLEScanner.test.ts
├── scan() finds devices matching "Vgate"
├── connect(address) connects within 10s
├── disconnect() closes gracefully
└── Emits events on state changes

DeviceStore.test.ts
├── addDevice() updates store
├── selectDevice() sets current
├── clearDevices() resets state
└── Subscribes to state changes

DevicesScreen.test.ts
├── Renders device list
├── Click on device triggers connect
├── Loading state shows during connect
└── Error shows connection failure
```

**Backend (Jest)**:
```
DeviceService.test.ts
├── register() saves to DB
├── getAllDevices() returns ordered list
├── recordConnection() updates timestamp
└── delete() removes device

DeviceRepository.test.ts (Integration)
├── TypeORM CRUD operations
├── Connection pooling
└── Transaction handling
```

### Performance Targets

- Scan duration: 30 seconds max
- Connect timeout: 10 seconds
- Reconnect (cached): < 2 seconds
- Device list render: < 100ms

### Dependency Chain

```
0001 (Architecture) → Foundation (Monorepo, DI)
       ↓
0002 (BLE) → BLEScanner + DeviceStore + Backend API
       ↓
0003 (UDS) → UDSHandler reads via BLE connection from 0002
       ↓
0005 (API) → Reuse DeviceRepository pattern
       ↓
0006 (Dashboard) → Uses DeviceStore from 0002
       ↓
0007 (SQLite) → Sync devices stored via 0002
```

---

## 2️⃣ Backend API CRUD Pattern (from SPEC 0002, extended in SPEC 0005)

### When to Use
- Creating REST endpoints for entities
- Persisting data to PostgreSQL (or in-memory)
- Validating input with Zod
- Returning DTOs (not domain entities)
- Adding operations by `:id` path (GET, PUT, DELETE, POST custom actions)

### Evolution
- **SPEC 0002**: POST /devices, GET /devices, POST /devices/reconnect (by address)
- **SPEC 0005**: Extended with GET /devices/:id, PUT /devices/:id, DELETE /devices/:id, POST /devices/:id/reconnect (by id)

### Architecture

```
HTTP Request
    ↓
Route Handler (api/routes/devices.ts)
    ↓
Controller (api/controllers/DeviceController.ts)
    ↓
Service (application/services/DeviceService.ts)
    ↓
Repository (infrastructure/repositories/DeviceRepository.ts)
    ↓
TypeORM Entity → Database
```

### Example: Device CRUD

**Route** (`api/routes/devices.ts`):
```typescript
router.post('/devices', createDevice)
router.get('/devices', getDevices)
router.get('/devices/:id', getDevice)
router.put('/devices/:id', updateDevice)
router.delete('/devices/:id', deleteDevice)
```

**Service** (`application/services/DeviceService.ts`):
```typescript
async createDevice(dto: CreateDeviceDTO): Promise<DeviceDTO>
async getAll(): Promise<DeviceDTO[]>
async getOne(id: string): Promise<DeviceDTO>
async update(id: string, dto: UpdateDeviceDTO): Promise<DeviceDTO>
async delete(id: string): Promise<void>
```

**Repository** (`infrastructure/repositories/DeviceRepository.ts`):
```typescript
async save(device: Device): Promise<Device>
async find(id: string): Promise<Device | null>
async findAll(): Promise<Device[]>
async findByAddress(address: string): Promise<Device | null>
async delete(id: string): Promise<void>
```

### Tests

```
CRUD Service tests
├── create() validates input
├── findAll() returns sorted list
├── update() merges fields
└── delete() removes record

Integration tests
├── HTTP POST → DB insert
├── HTTP GET → DB query
├── HTTP PUT → DB update
└── HTTP DELETE → DB remove
```

---

## 3️⃣ Database & TypeORM Pattern (from SPEC 0002)

### Entity Structure

```typescript
@Entity('devices')
export class Device {
  @PrimaryGeneratedColumn('uuid')
  id: string

  @Column('varchar', { length: 17, unique: true })
  address: string // MAC address, validated by BLEAddress VO

  @Column('varchar', { length: 255 })
  name: string

  @Column('enum', { enum: DeviceType })
  type: DeviceType // 'BLE' | 'Serial' | 'WiFi'

  @Column('timestamp', { default: () => 'CURRENT_TIMESTAMP' })
  createdAt: Date

  @Column('timestamp', { default: () => 'CURRENT_TIMESTAMP', onUpdate: 'CURRENT_TIMESTAMP' })
  lastConnected: Date

  @Column('boolean', { default: false })
  isFavorite: boolean
}
```

### Migrations

```bash
# Create migration
npx typeorm migration:create src/infrastructure/database/migrations/CreateDeviceTable

# Run migrations
npx typeorm migration:run

# Revert last
npx typeorm migration:revert
```

### Value Object: BLEAddress

```typescript
// Validates MAC address format: XX:XX:XX:XX:XX:XX
export class BLEAddress {
  static readonly PATTERN = /^([0-9A-Fa-f]{2}:){5}([0-9A-Fa-f]{2})$/

  private constructor(public readonly value: string) {}

  static create(address: string): Result<BLEAddress> {
    if (!this.PATTERN.test(address)) {
      return Result.fail('Invalid BLE address format')
    }
    return Result.ok(new BLEAddress(address))
  }
}
```

---

## 4️⃣ Mobile State Management (Zustand) (from SPEC 0002)

### Store Pattern

```typescript
import create from 'zustand'

interface DeviceStore {
  devices: Device[]
  selectedDevice: Device | null
  isConnecting: boolean
  
  // Actions
  addDevice: (device: Device) => void
  selectDevice: (device: Device | null) => void
  setConnecting: (bool: boolean) => void
}

export const useDeviceStore = create<DeviceStore>((set) => ({
  devices: [],
  selectedDevice: null,
  isConnecting: false,
  
  addDevice: (device) => set((state) => ({
    devices: [...state.devices, device]
  })),
  
  selectDevice: (device) => set({ selectedDevice: device }),
  
  setConnecting: (bool) => set({ isConnecting: bool })
}))
```

### Hook Usage in Components

```typescript
function DevicesScreen() {
  const devices = useDeviceStore(s => s.devices)
  const selectedDevice = useDeviceStore(s => s.selectedDevice)
  const addDevice = useDeviceStore(s => s.addDevice)
  
  return (
    <FlatList
      data={devices}
      renderItem={({item}) => (
        <TouchableOpacity onPress={() => selectDevice(item)}>
          <Text>{item.name}</Text>
        </TouchableOpacity>
      )}
    />
  )
}
```

---

## 5️⃣ Testing Patterns (from SPEC 0002)

### Jest Configuration

```javascript
// jest.config.js
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node', // backend
  // or 'react-native' for mobile
  
  collectCoverage: true,
  coveragePathIgnorePatterns: ['/node_modules/', '/dist/'],
  coverageThreshold: {
    global: {
      branches: 70,
      functions: 70,
      lines: 80,
      statements: 80
    }
  }
}
```

### Test Structure (Red → Green → Refactor)

**Red Phase** (test fails):
```typescript
describe('BLEScanner', () => {
  it('should find devices matching "Vgate"', async () => {
    const scanner = new BLEScanner()
    const devices = await scanner.scan()
    
    expect(devices).toBeDefined()
    expect(devices.every(d => d.name.includes('Vgate'))).toBe(true)
  })
})
```

**Green Phase** (make test pass):
```typescript
async scan(): Promise<Device[]> {
  const allDevices = await BleManager.scan()
  return allDevices.filter(d => d.name.includes('Vgate'))
}
```

**Refactor Phase** (optimize):
```typescript
private DEVICE_FILTER = 'Vgate'

async scan(): Promise<Device[]> {
  return (await BleManager.scan())
    .filter(d => d.name.includes(this.DEVICE_FILTER))
}
```

---

## 6️⃣ UDS Protocol Handler (from SPEC 0003)

### When to Use
- Implementing a request/response protocol over an injected transport (BLE, Serial)
- Need a per-command timeout + selective retry without coupling the application service
- Translating domain identifiers (strings) to a wire representation (bytes) without hardcoding

### Pattern A — Timeout + Retry over an injected connector

```typescript
// packages/backend/src/infrastructure/uds_handler.ts
// Timeout: manual Promise with setTimeout + clearTimeout on BOTH paths
// (avoids open handles in Jest; NO Promise.race without cleanup).
private sendWithTimeout(request: Buffer, op: string): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError(this.options.timeoutMs, op)), this.options.timeoutMs)
    this.connector.send(request)
      .then((data) => { clearTimeout(timer); resolve(data) })
      .catch((error) => { clearTimeout(timer); reject(error) })
  })
}

// Retry: ONLY on TimeoutError (an NRC/connection error does not recover
// by retrying). maxAttempts = TOTAL attempts (2 = 1 original + 1 retry).
private async withRetry<T>(fn: () => Promise<T>): Promise<T> { /* see uds_handler.ts */ }
```

### Pattern B — Identifier codec as injectable configuration

```typescript
// core/interfaces/did_codec.ts — minimal interface (ISP), 1 method
export interface DidCodec { encode(did: string): Buffer }

// infrastructure/did_codec.ts — injected map; adding a new DID
// = 1 config entry, ZERO changes in UDSHandler (OCP)
export function defaultDidMap(): ReadonlyMap<string, Buffer> {
  return new Map([['IDE00193', Buffer.from([0x00, 0x93])], ['IDE00201', Buffer.from([0x00, 0x01])]])
}
```

### Pattern C — Exception hierarchy with statusCode for generic middleware

```typescript
// core/exceptions/uds_error.ts — the error_handler middleware already maps
// error.statusCode → HTTP status; domains only declare the code.
// UDSError extends ProtocolError (default statusCode 502)
//   ├─ SessionNotOpenError  → statusCode = 409
//   ├─ UnknownDidError      → statusCode = 404
//   └─ UDSNegativeResponseError / UnexpectedResponseError → 502 (inherited)
// TimeoutError extends Error (generic, reusable) → statusCode = 504
```

### Gotcha — Inversify 6 + circular import
- Every constructor argument of an `@injectable()` class needs a decorator: for flat options use `@unmanaged()` + a TypeScript default (see `UDSHandler`).
- Decorated classes import `TYPES` from `@/di_types` (NOT `@/di_container`): the container imports the classes to bind them, and the reverse import leaves `TYPES` undefined at decoration time.

---

## 7️⃣ Real-time Polling UI (from SPEC 0006)

### When to Use
- Polling an endpoint at fixed intervals with visual feedback
- Avoiding overlapping requests (if previous fetch hasn't resolved)
- Displaying real-time data (sensor readings, alerts, charts)
- Combining pure presentational components (Gauge, LineChart, Banner) with stateful data layer

### Pattern & Reusability

**useAutoRefresh hook** (`packages/mobile/src/hooks/useAutoRefresh.ts`):
```typescript
// Generic, endpoint-agnostic polling
useAutoRefresh(callback: () => void | Promise<void>, intervalMs: number, enabled?: boolean)
// Latest-ref pattern (callback is always "fresh", no re-init on render)
// inFlight guard (prevents re-dispatch if previous fetch still pending)
// Cleanup in unmount
```

**Pure components** (Gauge, LineChart, AlertBanner):
- Receive data as props only
- No fetch inside
- Stateless: output = f(props)
- Testable in isolation
- Reusable in other dashboards (SPEC 0007+)

### Implementation Details

**Data Flow**:
1. Screen mounts → `useAutoRefresh(refresh, 500, true)` starts polling
2. Every 500ms (if previous fetch resolved) → `refresh()` calls `getSensorReading(did)`
3. Success → `setReading(r)`, `setHistory(pushReading(prev, r.value))`, `setConnected(true)`
4. Error (503/timeout) → `setConnected(false)` → render shows Reconnect button
5. Render: `classifyReading(value, range)` → status (OK/Warning/Error) → pass to components
6. Three pure components paint their part:
   - Gauge: svg needle rotation
   - LineChart: svg polyline (history buffer)
   - AlertBanner: conditional visibility + color

**Buffer Management** (`lib/sensor_status.ts`):
```typescript
pushReading(buffer: number[], value: number, max: number = 100): number[]
// Pure: [...buffer, value].slice(-max)
// Always ≤ max; oldest auto-discarded
// Immutable: triggers React re-render cleanly
```

### Files to Copy/Adapt (SPEC 0006 baseline)

```
packages/mobile/src/
├── hooks/useAutoRefresh.ts ← Generic polling hook
├── services/sensor_api.ts ← Just HTTP GET wrapper (SRP)
├── lib/sensor_status.ts ← Pure: classifyReading, pushReading
├── components/Gauge.tsx ← Pure svg
├── components/AlertBanner.tsx ← Pure presentational
├── components/LineChart.tsx ← Pure svg
└── screens/DashboardScreen.tsx ← Orchestration logic (state + wiring)
```

### Tests to Include

```
useAutoRefresh.test.ts
├── callback fires at intervalMs (fake timers)
├── No re-fire if callback pending (inFlight guard)
├── Cleanup on unmount
└── Cleanup on enabled=false

DashboardScreen.test.tsx (smoke)
├── Mounts without crash
├── Displays sensor value
├── AlertBanner visible on error status
├── Reconnect button visible on network error (503)

lib/sensor_status.test.ts
├── classifyReading: OK/Warning/Error logic
└── pushReading: buffer ≤ 100, FIFO discard
```

### Performance Targets

- Poll interval: 500ms (user-configurable)
- Render frame: < 16ms (verify manually, AC6)
- Buffer size: 100 (hardcoded), ~50s of history @ 500ms
- Component mount: <100ms

### Dependency Chain

```
0003 (UDS/GET /api/sensors/:id/readings) ← Data source
       ↓
0006 (useAutoRefresh + Gauge/LineChart) ← UI + polling
       ↓
0007 (SQLite sync) ← Could cache readings locally
```

---

## 📊 Skill Applicability Matrix

| Skill | 0003 UDS | 0004 Parser | 0005 API | 0006 Dashboard | 0007 SQLite |
|-------|---|---|---|---|---|
| BLE Connection | ✓ (use) | — | — | — | ✓ (use) |
| CRUD API | — | — | ✓✓ (clone) | — | — |
| TypeORM | — | — | ✓ (use) | — | ✓ (adapt) |
| Zustand Store | — | ✓ (adapt) | — | — | ✓ (adapt) |
| Jest Testing | ✓ (use) | ✓ (use) | ✓ (use) | ✓ (use) | ✓ (use) |
| UDS Protocol Handler | ✓✓ (origen) | ✓ (consume) | ✓ (use) | ✓ (use) | — |
| Real-time Polling UI | — | — | — | ✓✓ (origen) | ✓ (reuse) |

---

---

## 🗄️ Local SQLite Persistence (from SPEC 0007)

### When to Use
- Storing sensor readings on-device for offline analytics
- Reading historical data from disk on app startup
- Implementing automatic cleanup policies (e.g., retention windows)
- Ensuring UI robustness when storage I/O fails

### Architecture Pattern

```
DashboardScreen.tsx (React Native)
    ↓ mount → useEffect
useSensorHistory() hook (logic)
    ├─ initDatabase()        → expo-sqlite schema + DDL
    ├─ getRecentReadings()   → seed history from disk (7d window)
    ├─ deleteOlderThan()     → cleanup expired data (retention)
    └─ persist(reading)      → fire-and-forget insert on each refresh
```

### Files Reusable Pattern

```typescript
// 1. Schema + DDL (idempotent, versioned)
packages/mobile/src/db/schema.ts
  ├─ SCHEMA_VERSION = 1
  ├─ DB_NAME = 'coche.db'
  ├─ READINGS_TABLE = 'sensor_readings'
  └─ CREATE_READINGS_TABLE_SQL

// 2. Pure logic (no I/O, fully testable)
packages/mobile/src/lib/reading_retention.ts
  ├─ RETENTION_DAYS = 7
  ├─ isExpired(ts, now, days) → boolean
  ├─ cutoffMs(now, days) → number
  ├─ rowToReading(row) → PersistedReading (type mapping)
  └─ toValues(readings) → number[] (array for UI)

// 3. Wrapper over expo-sqlite (promise-based, no catch inside)
packages/mobile/src/services/storage.ts
  ├─ initDatabase() → Promise<void>
  ├─ insertReading(dto, ts?) → Promise<void>
  ├─ getRecentReadings(limit?) → Promise<PersistedReading[]>
  └─ deleteOlderThan(cutoffMs) → Promise<number>

// 4. Resilient wiring (try/catch + degrade to memory)
packages/mobile/src/hooks/useSensorHistory.ts
  ├─ initialHistory: number[] (from disk or [] on error)
  ├─ persist(reading) → void (fire-and-forget .catch)
  └─ ready: boolean (bootstrap complete)
```

### Key Decision Points

1. **Library choice**: `expo-sqlite` (not sqlite3 or TypeORM)
   - Why: React Native native → works in Expo Go
   - sqlite3 is Node.js only; TypeORM is too heavy

2. **Async wrapping**:
   - expo-sqlite v11 is callback-based (`transaction` + `executeSql`)
   - Wrap all SQL in `execAsync()` promise wrapper (single choke point)
   - Public functions reject on error → callers decide resilience

3. **Pure vs I/O separation**:
   - `reading_retention.ts`: pure functions (testable, no mocks)
   - `storage.ts`: wrapper that can fail (mocked in tests)
   - `useSensorHistory.ts`: owns resilience (try/catch, degrade)

4. **Retention policy**:
   - Computed by pure `cutoffMs(Date.now(), RETENTION_DAYS=7)` before SQL
   - SQL just executes the cutoff (SRP: policy ≠ IO)
   - Cleanup runs on app startup (one-shot)

### Applicability Notes

- **Compatible with**: Zustand stores, React hooks, any React Native stack
- **Adaptation path**: If switching `expo-sqlite` → `WatermelonDB` or `MMKV`, only update `storage.ts` + mock; pure functions unchanged
- **Scaling**: Supports 1000s of rows (indexed on `timestamp`), limit 100 per read (matches UI buffer)

### Testing Checklist

```
✓ reading_retention.test.ts → isExpired, cutoffMs, rowToReading (no mocks)
✓ storage.test.ts → initDatabase, insertReading, getRecentReadings, deleteOlderThan (mock expo-sqlite)
✓ useSensorHistory.test.ts → bootstrap (init+seed+cleanup), persist (fire-and-forget)
✓ DashboardScreen.test.tsx → smoke (no crash, persist called, seed applied)
✓ AC4: persist throws → no crash, logged only
```

---

## 🎨 Expo GL + three.js 3D Model Rendering (from SPEC 0009)

### When to Use
- Rendering 3D models (glTF/GLB) in React Native apps
- Auto-rotating product displays or visual assets
- Optimizing large 3D files with meshopt compression
- Handling GL failures gracefully with fallback UI
- Testing GL code in jest (mocked, without a real GL)

### Architecture Pattern

```
┌─ Vehicle3D.tsx (Component) ──────────────┐
│  ┌─ State: loading | ready | error      │
│  │  ┌─ GLView (expo-gl) + onContextCreate
│  │  │  ├─ Renderer (expo-three)
│  │  │  ├─ Scene + Camera + Lights (three.js)
│  │  │  ├─ GLTFLoader + MeshoptDecoder
│  │  │  ├─ loadModel(): Asset.fromModule → loader.loadAsync
│  │  │  ├─ Render loop: requestAnimationFrame + gl.endFrameEXP
│  │  │  └─ Cleanup: dispose() + cancelAnimationFrame
│  │  │
│  │  └─ Fallback UI (placeholder) if loading or error
│  │
│  └─ Attribute visible: "Modelo 3D: Ddiaz Design (CC BY-NC)"
└──────────────────────────────────────────┘
        ↓
  VehicleInfoCard (mounts Vehicle3D)
        ↓
  HomeScreen (renders VehicleInfoCard)
```

### Files Structure

```
packages/mobile/src/
├── components/Vehicle3D.tsx          ← Main component (state machine, GL logic)
├── components/Vehicle3D.test.tsx     ← Smoke tests (mock expo-gl)
├── components/VehicleInfoCard.tsx    ← MODIFIED: mounts Vehicle3D
│
packages/mobile/
├── metro.config.js                   ← NEW: assetExts += glb,gltf,bin
├── __mocks__/expo-gl.js              ← NEW: global jest mock
│
packages/mobile/assets/models/
└── seat_ibiza_fr.glb                 ← Optimized asset (6.35 MB, meshopt)
```

### Key Implementation Details

#### 1. **State Machine**
- `'loading'` (initial) → renders placeholder (e.g. in jest, GL not available)
- `'ready'` (GL setup completed) → hides placeholder, shows GLView
- `'error'` (any failure) → falls back to the placeholder (robust)

#### 2. **Loading the GLB**
```typescript
const loadModel = async (): Promise<THREE.Group> => {
  const asset = Asset.fromModule(require('../../assets/models/seat_ibiza_fr.glb'));
  await asset.downloadAsync();
  const uri = asset.localUri ?? asset.uri;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);  // ← CRITICAL: without this, it fails
  const gltf = await loader.loadAsync(uri);
  return gltf.scene;
};
```

**Mandatory**: `loader.setMeshoptDecoder(MeshoptDecoder)`. The GLB uses meshopt compression → without the decoder, loading fails → `setState('error')` → fallback.

#### 3. **Render Loop**
```typescript
const tick = (): void => {
  model.rotation.y += 0.008;  // Smooth auto-rotation
  renderer.render(scene, camera);
  gl.endFrameEXP();           // expo-gl: presents the frame
  rafRef.current = requestAnimationFrame(tick);
};
```

#### 4. **Cleanup (critical to avoid GPU leaks)**
```typescript
useEffect(() => {
  return () => {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    sceneRef.current?.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      mesh.geometry?.dispose?.();
      const mat = mesh.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose?.());
      else mat?.dispose?.();
    });
    rendererRef.current?.dispose?.();
  };
}, []);
```

The `?.` guards protect against null (important in jest where GL never initializes).

#### 5. **Metro Config (REQUIRED)**
```js
// packages/mobile/metro.config.js
const { getDefaultConfig } = require('expo/metro-config');
const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push('glb', 'gltf', 'bin');
module.exports = config;
```

Without this, `require('...glb')` does not resolve in Metro.

#### 6. **Jest Mocking (expo-gl)**
```js
// packages/mobile/__mocks__/expo-gl.js
const React = require('react');
const { View } = require('react-native');
exports.GLView = (props) => React.createElement(View, { testID: props.testID });
```

Jest auto-applies `__mocks__/`. Vehicle3D stays in 'loading' (no `onContextCreate`) → renders placeholder + attribution (AC3 verified).

### GLB Asset Optimization

```bash
npm install -g gltf-transform @gltf-transform/core @gltf-transform/extensions

# Compress: 45.83 MB → 6.35 MB (7x)
gltf-transform optimize --compress meshopt --texture-size 512 \
  original.glb optimized.glb
```

**Why meshopt**: efficient geometric compression; fast GPU decompression; minimal overhead.

### Verifiable Acceptance Criteria in Tests

| AC | Verification | Method |
|----|---|---|
| AC1 | Model visible on screen | Manual (Expo Go) |
| AC2 | Smooth auto-rotation | Manual |
| AC3 | No asset → placeholder, no crash | Jest smoke test |
| AC4 | Visible attribution | Jest: `getByTestId('vehicle-3d-attribution')` |
| AC5 | No GPU leaks/FPS drops | Manual (app stress test) |

### Applicability Notes

- **Compatible with**: React Native 0.70+, Expo SDK 49+, three.js 0.155+
- **Limitations**: No gestures (swipe rotation) in this SPEC → deferred to a future SPEC
- **Performance**: Low-poly model, 1 DirectionalLight, single Renderer → typically 30-60 FPS on mid-range devices
- **Fallback resilience**: Full try/catch in `onContextCreate` → no GL failure crashes the app

### Dependencies

```json
{
  "expo-gl": "~13.0.1",
  "expo-three": "^8.0.0",
  "three": "0.155.0",
  "expo-asset": "~8.10.1"
}
```

### Testing Checklist

```
✓ Vehicle3D mounts without crashing (render(<Vehicle3D />))
✓ Placeholder visible in jest (GL mocked, never 'ready')
✓ Attribution ("Ddiaz Design (CC BY-NC)") present
✓ VehicleInfoCard's 95 previous tests still green (regression)
✓ __mocks__/expo-gl.js auto-applied by jest
✗ AC1/AC2/AC5 (real render, rotation, perf) → Manual user check in Expo
```

---

## 🧭 React Navigation Catalog-Driven UI (from SPEC 0008)

### When to Use
- Screen navigation based on dynamic catalog or data-driven selection
- Parametrized dashboards that change based on user choice
- Native stack navigation with route params
- Conditional rendering by data type (LINEAR/BITFIELD sensors, enum-based branches)

### Pattern & Reusability

**Catalog as constant** (`lib/sensor_catalog.ts`):
```typescript
export interface SensorCatalogEntry {
  did: string
  name: string
  unit: string
  kind: 'LINEAR' | 'BITFIELD'
  min?: number
  max?: number
}

export const SENSOR_CATALOG: readonly SensorCatalogEntry[] = [
  { did: 'IDE00193', name: 'Presión...', unit: 'bar', kind: 'LINEAR', min: 5, max: 16 },
  { did: 'IDE00202', name: 'Estado...', unit: 'boolean', kind: 'BITFIELD' }
]
```

**React Navigation native stack** (`navigation/RootNavigator.tsx`):
```typescript
type RootStackParamList = {
  Home: undefined
  Dashboard: { sensor: SensorCatalogEntry }
}

<Stack.Navigator initialRouteName="Home">
  <Stack.Screen name="Home" component={HomeScreen} />
  <Stack.Screen name="Dashboard" component={DashboardScreen} options={{
    title: route.params?.sensor?.name // Dynamic title
  }} />
</Stack.Navigator>
```

**Screen acceptance of route params** (retrocompat with tests):
```typescript
export function DashboardScreen(props: Partial<DashboardScreenProps> & { sensor?: SensorCatalogEntry }): JSX.Element {
  // Resolution order: props.sensor > route.params.sensor > DEFAULT_SENSOR
  const sensor = props.sensor ?? props.route?.params?.sensor ?? DEFAULT_SENSOR
  
  if (sensor.kind === 'LINEAR') {
    // Gauge(min/max from sensor) + LineChart + AlertBanner
  } else {
    // BooleanIndicator (ON/OFF)
  }
}
```

### Files Reusable Pattern

```
Mobile Navigation Scaffold:
├── navigation/RootNavigator.tsx ← Types + Stack definition (D1)
├── navigation/types.ts ← Export HomeScreenProps, DashboardScreenProps
├── lib/sensor_catalog.ts ← Catalog constant (D2)
├── components/SensorMenu.tsx ← List + onSelect callback
├── components/VehicleInfoCard.tsx ← Info + placeholder (D3)
├── components/BooleanIndicator.tsx ← ON/OFF for BITFIELD
├── screens/HomeScreen.tsx ← Welcome + menu (wiring nav)
├── screens/DashboardScreen.tsx ← Parametrized by sensor (branches by kind)
└── App.tsx ← SafeAreaProvider + NavigationContainer + RootNavigator
```

### Key Decision Points

1. **Catalog location**: Constant in mobile (D2 offline), not backend endpoint
   - Faster: no network wait for menu
   - Sync: manually mirror `odx_formulas.json` to `sensor_catalog.ts`
   - Fallback: add new sensor to backend, then to mobile catalog

2. **Route param type safety** (D1):
   - Define `RootStackParamList` discriminated by route name
   - Export `HomeScreenProps = NativeStackScreenProps<RootStackParamList, 'Home'>`
   - Screen accepts props directly (tests) + route props (nav real)

3. **Retrocompat with tests** (D4):
   - Component signature: `Partial<NavigationProps> & { sensor?: SensorCatalogEntry }`
   - Tests pass `sensor={...}` directly
   - Nav real passes route params
   - Default fallback for both absent

4. **Conditional rendering by kind** (D5/D6):
   - LINEAR: Gauge + LineChart (uses sensor.min/max)
   - BITFIELD: BooleanIndicator only (no Gauge)
   - No attempt to plot non-numeric sensors

5. **3D placeholder** (D3):
   - Deferred to future SPEC (requires expo-gl + asset)
   - Marked in UI: "Modelo 3D — próximamente" ("3D model — coming soon")
   - Reserve visual space in VehicleInfoCard

### Tests to Include

```typescript
// Navigation types + Stack
App.test.tsx (optional)
├── SafeAreaProvider + NavigationContainer + RootNavigator mount
└── Home screen visible initially

// Catalog
sensor_catalog.test.ts
├── SENSOR_CATALOG has 3 entries with correct DIDs/kinds
└── DEFAULT_SENSOR = IDE00193

// Components
SensorMenu.test.tsx
├── Renders catalog items
└── onSelect fires with correct entry

VehicleInfoCard.test.tsx
├── Shows vehicle + platform + connection status
└── Placeholder visible with "Modelo 3D — próximamente"

BooleanIndicator.test.tsx
├── value !== 0 → 'ON' (green)
└── value === 0 → 'OFF' (grey)

HomeScreen.test.tsx (updated)
├── Renders welcome + card + menu
└── Tap sensor → navigation.navigate('Dashboard', { sensor })

DashboardScreen.test.tsx (extended)
├── LINEAR sensor (IDE00201): Gauge renders with sensor.min/max (0–300)
├── BITFIELD sensor (IDE00202): BooleanIndicator renders
└── Existing tests (0006) still pass via DEFAULT_SENSOR
```

### Mock Pattern (safe-area-context)

```typescript
// Top of any test file that renders App or wrapped components:
jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default
);
```

### Applicability Notes

- **Reuse in**: Any mobile app with catalog-driven UI (diagnostics, settings menus, feature toggles by enum)
- **Adaptation path**: Replace `SensorCatalogEntry` with `FeatureEntry` or `MenuEntry`; pattern stays identical
- **Scaling**: Catalog constant scales to 100s entries (no perf impact); add pagination if > 50 menu items

### Dependency Chain

```
0006 (Real-time Dashboard) ← Base parametrizable screen
       ↓
0007 (SQLite Sync) ← Persists readings from any sensor
       ↓
0008 (Navigation + Catalog) ← Adds menu + routing (origin of this skill)
       ↓
0009 (3D visualization) ← Extends VehicleInfoCard placeholder with real 3D
```

---

**Version**: 1.5 (SPEC 0002-0008, with new React Navigation Catalog skill)
**Updated**: 2026-07-06
**Maintained by**: Agente Docs
**Latest Extension**: SPEC 0008 introduced React Navigation native stack + catalog-driven parametrized dashboard for flexible sensor selection, with retrocompat for tests and deferred 3D visualization
