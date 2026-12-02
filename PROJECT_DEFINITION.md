# PROJECT_DEFINITION — Coche OBD II Scanner

**Version**: 1.0  
**Date**: 2026-07-02  
**Status**: APPROVED (historical — see the supersession notice below)

---

> ⚠️ **Partially superseded (2026-07-21)**: this document describes the original design — backend as central hub, mobile as an HTTP "thin client" (§3.4), web dashboard as part of the future scope (§1). The user has since decided that **the only product is the native Android app**, with no deployed backend and no web dashboard (see the `CLAUDE.md` header and `specs/ANDROID_MOBILE_ROADMAP.md`). This document is kept as a historical record of the stack decisions (TypeScript vs C#, Clean Architecture, DIP), which **remain in force** — only the backend↔mobile↔web topology (§3.4, §5, §8 Docker/PostgreSQL as a service) has changed: today the backend is a source of logic that gets copied into mobile, not a running service.

---

## 1. Project Vision

**Mission**: Build a universal OBD II diagnostic platform that democratizes access to vehicle data, enabling:
- ✅ Real-time sensor reading (pressure, current, temperature)
- ✅ Fault analysis (DTCs) with a smart decision tree
- ✅ Deep HVAC diagnostics (EC 561/2006 compliance does not apply, but the architecture is extensible)
- ✅ Use from Android, with no need for proprietary software (VW, Bosch)

**MVP scope** (Phase 1):
- REST API backend (Node.js + Express)
- Vgate iCar Pro connection (Bluetooth 4.0)
- HVAC sensor reading on Seat Ibiza MQB A0
- Basic Android APK (React Native + Expo)
- PostgreSQL persistence

**Future scope** (Phase 2+):
- Multi-OEM support (Bosch, Delphi)
- Advanced web UI (dashboard, history)
- Predictive analysis (ML)
- Direct CAN integration (not just OBD)

---

## 2. Justified Technical Stack

### Why TypeScript (NOT C# .NET)?

| Criterion | TypeScript | C# .NET | Winner |
|----------|-----------|---------|---------|
| **Mature OBD II** | ✅ python-obd equivalent | ❌ Few libraries | **TS** |
| **Android export** | ✅ React Native native | ❌ MAUI, Xamarin deprecated | **TS** |
| **Single language** | ✅ Backend + mobile | ❌ 2 languages | **TS** |
| **Pure UDS/CAN** | ✅ Easy to implement | ✅ Easy to implement | TIE |
| **BLE libraries** | ✅ react-native-ble-plx | ⚠️ Less mature | **TS** |
| **Learning curve** | ✅ JS with types | ⚠️ More verbose | **TS** |
| **Mission-critical production** | ⚠️ Node.js, but serverless ready | ✅ Robust .NET | TIE |

**Decision**: TypeScript wins on flexibility, exportability and OBD II library maturity.

### Why a Monorepo (Lerna + Yarn Workspaces)?

```
Advantages:
✅ Shared code (DTOs, types) without publishing to npm
✅ Automatic version synchronization
✅ Unified CI/CD (one repo = one flow)
✅ Easy cross-package refactoring
✅ DevX: one npm install, all packages ready

Rejected alternatives:
❌ Separate repos: DTO duplication, complicated CI
❌ Private npm packages: versioning overhead
```

---

## 3. Architectural Decisions

### 3.1 Clean Architecture + DDD

**Why**:
- ✅ Domain logic separated from infrastructure (we switch BLE → serial without touching core)
- ✅ Testable (interface mocks)
- ✅ Scalable (adding an OEM means adding an adapter)

**Layers**:
```
api/              (Express routes + schemas)
    ↓
application/      (Services + DTOs)
    ↓
core/             (Entities, Value Objects, Interfaces)
    ↓
infrastructure/   (BLE, UDS, Database, Cache)
```

### 3.2 Dependency Inversion Principle (CRITICAL)

```typescript
// ❌ BAD (tight coupling)
class ScanService {
  private ble = new BLEConnection()
  async connect() { await this.ble.connect() }
}

// ✅ GOOD (DIP)
interface IDeviceConnector {
  connect(address: string): Promise<void>
}

class ScanService {
  constructor(private connector: IDeviceConnector) {}
  async connect(address: string) { 
    await this.connector.connect(address) 
  }
}

// Inject into the DI container
container.bind<IDeviceConnector>('DeviceConnector')
  .to(BLEConnection)  // Or SerialConnection
```

**Advantage**: if VGate changes its protocol tomorrow, we only replace `BLEConnection`, not `ScanService`.

### 3.3 Database: PostgreSQL (Backend) + SQLite (Mobile)

| Aspect | PostgreSQL | SQLite | Decision |
|--------|-----------|--------|----------|
| **Backend** | ✅ Scalable, complex relations | ❌ Single-file | **PostgreSQL** |
| **Mobile** | ⚠️ Requires a server | ✅ Embedded, offline-first | **SQLite** |

```
Backend: PostgreSQL
  ├─ Stores history, configuration, users
  └─ TypeORM migrations
  
Mobile: SQLite (react-native-sqlite-storage)
  ├─ Local sensor cache
  ├─ Offline history
  └─ Sync to PostgreSQL via API
```

### 3.4 Backend ↔ Mobile Communication

```
Mobile (React Native)
    ↓ HTTP/REST (axios)
Backend (Express)
    ↓ Adapters (BLE, Serial, UDS)
Device (Vgate iCar Pro)
    ↓ CAN Bus
Vehicle (Seat Ibiza)
```

**Why NOT have mobile connect directly over BLE**:
- ❌ Duplicated logic (UDS protocol in backend + mobile)
- ❌ Hard to keep in sync
- ✅ Centralize logic in the backend, mobile is a thin client

---

## 4. Technical Requirements Mapping

### Physical Connection (Vgate iCar Pro)

```typescript
// infrastructure/ble_connection.ts
interface BLEConfig {
  deviceName: string      // "Vgate iCar Pro"
  serviceUUID: string     // BLE service UUID
  rxCharacteristic: string
  txCharacteristic: string
  baudRate: 500           // kbps for CAN
}

class BLEConnection implements IDeviceConnector {
  async connect(address: string): Promise<void>
  async send(data: Buffer): Promise<Buffer>  // For UDS frames
  async disconnect(): Promise<void>
}
```

### UDS Protocol (ISO 14229)

```typescript
// infrastructure/uds_handler.ts
class UDSHandler implements IProtocolHandler {
  // Sends: 10 03 (extended diagnostic session)
  async openExtendedSession(): Promise<void>
  
  // Reads sensor: IDE00193 (refrigerant pressure)
  async readDataByIdentifier(did: string): Promise<Buffer>
  
  // Handles errors: 7F 22 31, 4E 4F 20 44
  async handleNegativeResponse(response: Buffer): Promise<void>
}
```

### Value Conversion (ODX)

```typescript
// infrastructure/odx_translator.ts
class ODXTranslator {
  // Mapping: IDE00193 → pressure in bar
  private formulas = {
    IDE00193: (bytes: Buffer) => {
      // Formula: (byte[0] * 0.5) + 0 = pressure in bar
      return (bytes[0] * 0.5)
    },
    IDE00201: (bytes: Buffer) => {
      // Formula: byte[0] = current in mA
      return bytes[0]
    }
  }
  
  translate(did: string, rawBytes: Buffer): number {
    return this.formulas[did](rawBytes)
  }
}
```

### Decision Tree (HVAC Diagnostics)

```typescript
// application/services/hvac_analyzer.ts
class HVACAnalyzer {
  analyze(pressure: number, current: number, state: boolean): DiagnosticResult {
    // Logic: if P < 2 → leak, if P > 25 → fan failure, etc.
    if (pressure < 2) return { fault: 'LEAK_DETECTED', severity: 'HIGH' }
    if (pressure > 25) return { fault: 'FAN_FAILURE', severity: 'CRITICAL' }
    if (state && current === 0) return { fault: 'VALVE_STUCK', severity: 'MEDIUM' }
    return { fault: 'HEALTHY', severity: 'NONE' }
  }
}
```

---

## 5. REST API (Backend)

### Main Endpoints

```
GET    /api/devices              ← Paired devices
POST   /api/devices/:id/connect  ← Connect Vgate
GET    /api/devices/:id/sensors  ← List available sensors
GET    /api/sensors/:id/readings ← Real-time reading
GET    /api/diagnostics          ← Fault history
POST   /api/diagnostics/scan     ← Start a full scan
```

### Example Response

```json
GET /api/sensors/IDE00193/readings

{
  "sensor_id": "IDE00193",
  "name": "Refrigerant Pressure",
  "value": 12.5,
  "unit": "bar",
  "timestamp": "2026-07-02T10:30:45Z",
  "status": "OK",
  "normal_range": [5, 16]
}
```

---

## 6. Mobile App (React Native + Expo)

### Main Screens

```
HomeScreen
  ├─ Connection status
  ├─ "Escanear" (Scan) button
  └─ Latest readings

DevicesScreen
  ├─ List of paired VGates
  ├─ BLE search
  └─ Connection history

SensorScreen
  ├─ Real-time charts (pressure, current)
  ├─ HVAC alerts
  └─ History (last 1h)

DiagnosticsScreen
  ├─ DTCs found
  ├─ Visual decision tree
  └─ Repair recommendations
```

### APK Export

```bash
# Development (Expo Go)
cd packages/mobile && npm start

# Production (EAS Build → APK)
cd packages/mobile && eas build --platform android
# Produces: coche-app.apk (installable on any Android)
```

---

## 7. Testing Strategy

### Backend

```typescript
// tests/unit/odx_translator.test.ts
describe('ODXTranslator', () => {
  it('should convert IDE00193 bytes to bar pressure', () => {
    const translator = new ODXTranslator()
    const result = translator.translate('IDE00193', Buffer.from([0x18]))
    expect(result).toBe(12) // (0x18 * 0.5) = 12 bar
  })
})

// tests/integration/uds_handler.test.ts
describe('UDSHandler', () => {
  it('should open extended diagnostic session', async () => {
    const ble = new MockBLEConnection()
    const uds = new UDSHandler(ble)
    await uds.openExtendedSession()
    expect(ble.lastSent).toEqual(Buffer.from([0x10, 0x03]))
  })
})
```

### Mobile

```typescript
// tests/unit/hvac_analyzer.test.ts
describe('HVACAnalyzer', () => {
  it('should detect refrigerant leak', () => {
    const analyzer = new HVACAnalyzer()
    const result = analyzer.analyze(1.5, 50, true)
    expect(result.fault).toBe('LEAK_DETECTED')
  })
})

// tests/e2e/sensor_reading.e2e.ts (Detox)
describe('Sensor Reading Flow', () => {
  it('should display real-time pressure gauge', async () => {
    await element(by.id('connect-btn')).multiTap()
    await waitFor(element(by.text('12.5 bar'))).toBeVisible()
  })
})
```

---

## 8. DevOps & Deployment

### Docker (Backend)

```dockerfile
# Dockerfile
FROM node:20-alpine
WORKDIR /app
COPY packages/backend .
RUN npm install --omit=dev
EXPOSE 3000
CMD ["npm", "start"]
```

### Docker Compose

```yaml
version: '3.9'
services:
  postgres:
    image: postgres:15-alpine
    environment:
      POSTGRES_DB: coche
      POSTGRES_PASSWORD: dev
    ports:
      - "5432:5432"
  
  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"
  
  backend:
    build: ./packages/backend
    ports:
      - "3000:3000"
    depends_on:
      - postgres
      - redis
    environment:
      DATABASE_URL: postgres://user:password@postgres:5432/coche
```

### Android APK

```bash
# Via EAS (Expo cloud build)
eas build --platform android

# Output: coche-app.apk (distributable to the Play Store or as a direct APK)
```

---

## 9. Security & Compliance

### Data Sensitivity

```typescript
// Core values (NO PII)
- Sensor readings (pressure, current) ✅ Safe to store
- Vehicle identifiers (VIN, license plate) ⚠️ Encrypt at rest
- Device logs (timestamps) ✅ Safe

// Mobile ↔ Backend
- Use HTTPS only (Express + helmet middleware)
- API key auth (Bearer token)
- SQLite encryption on mobile (SQLCipher)
```

### Privacy

```typescript
// We do not send data to third parties without consent
// Local history by default
// Cloud sync is opt-in (future)
```

---

## 10. Success Criteria (MVP)

- [ ] Backend connects to the Vgate iCar Pro over BLE
- [ ] Reads sensor IDE00193 (pressure) correctly
- [ ] Interprets UDS codes (10 03, 7F 22 31, etc.)
- [ ] Android APK installable on any phone
- [ ] Mobile shows a real-time pressure chart
- [ ] Tests > 80% coverage (backend)
- [ ] Complete web documentation

---

## 11. Timeline (Indicative)

```
Week 1:
  - SPEC 0001: Scaffolding (structure + DI)
  - SPEC 0002: BLE Connection Manager

Week 2:
  - SPEC 0003: UDS Protocol Handler
  - SPEC 0004: ODX Translator

Week 3:
  - SPEC 0005: Sensor Data Service
  - SPEC 0006: HVAC Analyzer

Week 4:
  - SPEC 0007: React Native App Scaffold
  - SPEC 0008: Sensor UI Components

Week 5:
  - SPEC 0009: API Integration (mobile ↔ backend)
  - Testing & bug fixes

Week 6:
  - SPEC 0010: APK Build & Distribution
  - Production deployment
```

---

## 12. References & Resources

- **CAN Bus**: ISO 15765-4, 15765-2
- **UDS Protocol**: ISO 14229-1 (Diagnostic Services)
- **OBD-II**: ISO 15031-5 (PID definitions)
- **Vgate iCar Pro**: Datasheet (BLE UUID mapping)
- **React Native**: https://reactnative.dev/
- **Expo**: https://expo.dev/
- **TypeORM**: https://typeorm.io/
- **Express.js**: https://expressjs.com/

---

**Approved by**: LLM Orchestration System  
**Next document**: SPEC 0001: ArchitectureFoundation
