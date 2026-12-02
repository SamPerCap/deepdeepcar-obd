# Coche — Architecture Guide

## Clean Architecture Overview

Coche sigue **Clean Architecture** con 4 capas independientes que se comunican hacia adentro:

```
┌─────────────────────────────────────────────────────┐
│ API Layer (Express HTTP)                            │
│ ├─ Controllers (request/response)                   │
│ ├─ Routes (/health, /devices, /sensors)            │
│ └─ Schemas (Zod validation)                        │
└─────────────────────────────────────────────────────┘
            ↓ depende de (injected)
┌─────────────────────────────────────────────────────┐
│ Application Layer (Business Logic)                  │
│ ├─ Services (ScanService, DiagnosisService)        │
│ ├─ DTOs (DeviceReadingDTO, SensorDTO)              │
│ ├─ Mappers (Entity ↔ DTO)                          │
│ └─ Use Cases (orquestación)                        │
└─────────────────────────────────────────────────────┘
            ↓ depende de (interfaces)
┌─────────────────────────────────────────────────────┐
│ Core/Domain Layer (Business Rules)                  │
│ ├─ Entities (Device, Sensor, SensorReading)        │
│ ├─ Value Objects (BLEAddress, SensorValue)         │
│ ├─ Interfaces (IDeviceConnector, IProtocolHandler) │
│ └─ Exceptions (ConnectionError, ProtocolError)     │
└─────────────────────────────────────────────────────┘
            ↑ implementado por
┌─────────────────────────────────────────────────────┐
│ Infrastructure Layer (Adapters & I/O)              │
│ ├─ BLE Adapter (Vgate iCar Pro)                    │
│ ├─ Serial Adapter (ELM327 fallback)                │
│ ├─ UDS Protocol Handler (ISO 14229)                │
│ ├─ CAN Parser (frame decoding)                     │
│ ├─ ODX Translator (byte to value formulas) — SPEC 0004 │
│ │   ├─ Schema: Zod discriminated union (LINEAR, BITFIELD, LOOKUP)
│ │   ├─ Strategies: typed map with compile-time exhaustiveness
│ │   ├─ Loader: fail-fast validation + singleton DI
│ │   └─ Config: odx_formulas.json (runtime updateable)
│ ├─ Database (TypeORM + PostgreSQL)                 │
│ ├─ Cache (Redis)                                   │
│ └─ External loaders (ODX file parser)              │
└─────────────────────────────────────────────────────┘
```

---

## Dependency Direction

- **API** depende de **Application** (inyecta servicios)
- **Application** depende de **Core** (inyecta interfaces)
- **Core** NO depende de nada (puro dominio)
- **Infrastructure** implementa interfaces de **Core**

**Regla crítica**: Nunca importes de una capa más externa a una más interna. Ejemplo:

```typescript
// ✅ CORRECTO
// api/controllers/device_controller.ts importa Application
import { ScanService } from '@/application/services'

// ✅ CORRECTO
// application/services/scan_service.ts importa Core (interfaces)
import { IDeviceConnector } from '@/core/interfaces'

// ❌ INCORRECTO
// core/entities/device.ts importa de API
import { DeviceController } from '@/api/controllers' // NO HAGAS ESTO

// ❌ INCORRECTO
// core/entities/device.ts importa Infrastructure concretamente
import { BLEConnection } from '@/infrastructure' // NO HAGAS ESTO
```

---

## Package Structure

### Backend (`packages/backend/`)

```
src/
├── core/                              ← Domain layer
│   ├── entities/
│   │   ├── device.ts                  ← Entity (uuid, address, status)
│   │   ├── sensor.ts                  ← Entity (did, name, unit)
│   │   ├── diagnostic.ts              ← Entity (fault code, severity)
│   │   └── device_connection.ts       ← Aggregate root
│   │
│   ├── value_objects/
│   │   ├── ble_address.ts             ← VO (validates XX:XX:XX:XX:XX:XX)
│   │   ├── sensor_reading.ts          ← VO (value + unit + range)
│   │   ├── uds_response.ts            ← VO (SPEC 0003 — parses UDS response frames)
│   │   ├── diagnostic_identifier.ts   ← VO (DID string validation)
│   │   ├── diagnostic_fault.ts        ← VO (P0128, module, description)
│   │   └── can_message.ts             ← VO (id, dlc, data payload)
│   │
│   ├── interfaces/
│   │   ├── device_connector.ts        ← IDeviceConnector
│   │   ├── protocol_handler.ts        ← IProtocolHandler (UDS)
│   │   ├── ble_byte_pipe.ts           ← BleBytePipe (SPEC 0011 — mockable BLE transport abstraction; concrete noble impl deferred)
│   │   ├── did_codec.ts               ← DidCodec (SPEC 0003 — DID→bytes mapping)
│   │   ├── sensor_parser.ts           ← ISensorParser (ODX formulas)
│   │   └── diagnostic_analyzer.ts     ← IDiagnosticAnalyzer
│   │
│   ├── constants/
│   │   └── uds_nrc.ts                 ← UDS_NRC_MESSAGES + nrcMessage() (SPEC 0003)
│   │
│   └── exceptions/
│       ├── connection_error.ts        ← (MODIFIED — +statusCode = 503)
│       ├── protocol_error.ts          ← (MODIFIED — +statusCode = 502)
│       ├── uds_error.ts               ← (NEW, SPEC 0003 — UDSError + subclasses)
│       ├── timeout_error.ts           ← (NEW, SPEC 0003 — generic transport timeout)
│       └── parse_error.ts
│
├── infrastructure/                    ← Adapters & I/O
│   ├── ble_connection.ts              ← Implements IDeviceConnector (Vgate, stub)
│   ├── serial_connection.ts           ← Implements IDeviceConnector (ELM327)
│   ├── ble/                           ← BLE Transport Layer (SPEC 0011 — core delivered, hardware deferred)
│   │   ├── elm327_device_connector.ts ← Implements IDeviceConnector: ELM327 init + UDS↔ELM327 translation (RF2, RF3, RF5)
│   │   ├── elm327_codec.ts            ← Pure UDS bytes ↔ ELM327 ASCII-hex codec (RF2 logic)
│   │   └── elm327_errors.ts           ← Elm327Error extends ProtocolError (statusCode: 502)
│   ├── uds_handler.ts                 ← Implements IProtocolHandler (ISO 14229, SPEC 0003)
│   ├── uds_constants.ts               ← UDS_SERVICE, UDS_POSITIVE_RESPONSE (SPEC 0003)
│   ├── did_codec.ts                   ← MapDidCodec + defaultDidMap (SPEC 0003)
│   ├── can_parser.ts                  ← CAN frame decoding
│   ├── odx_translator.ts              ← Implements ISensorParser (SPEC 0004)
│   ├── odx_formula_schema.ts           ← Zod schemas (SPEC 0004)
│   ├── odx_formula_strategies.ts       ← Strategy map (SPEC 0004)
│   ├── odx_formula_loader.ts           ← Loader + validation (SPEC 0004)
│   ├── odx_formulas.json               ← Config catalog (SPEC 0004)
│   │
│   ├── database/
│   │   ├── models.ts                  ← TypeORM entities
│   │   ├── repositories.ts            ← DeviceRepository, SensorRepository
│   │   └── migrations/
│   │       ├── 1720000000000-CreateDevicesTable.ts
│   │       ├── 1720000001000-CreateSensorsTable.ts
│   │       └── 1720000002000-CreateReadingsTable.ts
│   │
│   ├── cache/
│   │   └── redis_cache.ts             ← Caching layer (opcional)
│   │
│   └── external/
│       └── odx_loader.ts              ← Load ODX XML files
│
├── application/                       ← Business logic layer
│   ├── services/
│   │   ├── scan_service.ts            ← Orquesta conexión + lectura
│   │   ├── sensor_reading_service.ts  ← Orquesta UDS + ODX parsing (SPEC 0003)
│   │   ├── diagnosis_service.ts       ← Lee DTCs + análisis
│   │   ├── hvac_analyzer.ts           ← Temperatura, A/C
│   │   └── alert_service.ts           ← Alertas de faults
│   │
│   ├── dto.ts                         ← DeviceDTO, SensorDTO, ReadingDTO
│   ├── mappers.ts                     ← Entity ↔ DTO mappings
│   └── use_cases/                     ← Orchestration (futuro)
│
├── api/                               ← HTTP layer (Express)
│   ├── routes/
│   │   ├── devices.ts                 ← GET /devices, POST /devices/{id}/connect
│   │   ├── sensors.ts                 ← GET /sensors, GET /sensors/{id}/readings (SPEC 0003 + 0004)
│   │   ├── diagnostics.ts             ← GET /diagnostics/{deviceId}/dtcs
│   │   └── hvac.ts                    ← GET /hvac/{deviceId}/climate
│   │
│   ├── controllers/
│   │   ├── device_controller.ts
│   │   ├── sensor_controller.ts
│   │   └── diagnostic_controller.ts
│   │
│   ├── schemas.ts                     ← Zod request/response validation
│   ├── middleware/
│   │   └── error_handler.ts           ← Centralized error handling
│   │
│   └── filters/                       ← Response formatting
│
├── di_container.ts                    ← Inversify DI setup
├── config.ts                          ← Env vars, app config
├── main.ts                            ← Express app factory
└── index.ts                           ← Server startup

tests/
├── unit/
│   ├── core/
│   │   ├── entities/
│   │   │   └── device.test.ts
│   │   └── value_objects/
│   │       └── ble_address.test.ts
│   ├── application/
│   │   └── services/
│   │       └── scan_service.test.ts
│   └── infrastructure/
│       └── ble_connection.test.ts
│
├── integration/
│   ├── api.integration.test.ts        ← Express endpoints
│   └── database.integration.test.ts
│
└── e2e/
    └── device_scan.e2e.test.ts
```

### Mobile (`packages/mobile/`)

```
src/
├── screens/
│   ├── HomeScreen.tsx                 ← Main navigation
│   ├── DevicesScreen.tsx              ← BLE discovery + pairing UI
│   ├── SensorScreen.tsx               ← Live readings
│   └── DiagnosticsScreen.tsx          ← Fault codes
│
├── components/
│   ├── DeviceList.tsx                 ← BLE device list UI (SPEC 0002)
│   ├── BLEConnectionWidget.tsx        ← Connection status indicator
│   ├── SensorGauge.tsx                ← Live data display
│   ├── FaultAlert.tsx                 ← DTC notifications
│   └── StatusBar.tsx                  ← Top bar status
│
├── services/
│   ├── api_client.ts                  ← HTTP to backend
│   ├── ble_scanner.ts                 ← BLE device scanning (SPEC 0002)
│   │   └─ scanDevices(): Promise<Device[]>
│   │   └─ connect(deviceId): Promise<void>
│   │   └─ disconnect(): Promise<void>
│   └── storage.ts                     ← SQLite persistence
│
├── store/
│   ├── device_store.ts                ← Zustand (SPEC 0002)
│   │   └─ State: { devices, selectedDevice, isConnecting, lastConnected }
│   │   └─ Actions: setDevices, selectDevice, setConnecting, addDevice
│   ├── sensor_store.ts                ← Live sensor readings
│   └── ui_store.ts                    ← UI state (modals, tabs)
│
├── hooks/
│   ├── useConnection.ts               ← Auto-reconnect logic (SPEC 0002)
│   ├── useSensors.ts                  ← Custom hook (sensor polling)
│   └── useBackendSync.ts              ← API sync
│
├── navigation/
│   └── RootNavigator.tsx              ← React Navigation setup (includes DevicesScreen)
│
├── App.tsx                            ← Root component
└── config.ts                          ← App constants

tests/
├── unit/
│   ├── services/
│   │   └── ble_scanner.test.ts        ← BLE scanning tests (SPEC 0002)
│   ├── hooks/
│   │   ├── useConnection.test.tsx     ← Connection logic tests (SPEC 0002)
│   │   └── useSensors.test.tsx
│   └── components/
│       ├── DeviceList.test.tsx        ← Device list UI tests (SPEC 0002)
│       └── BLEConnectionWidget.test.tsx
│
└── e2e/ (Detox)
    ├── device_pairing.e2e.test.ts     ← BLE pairing flow (SPEC 0002)
    ├── device_connection.e2e.test.ts
    └── sensor_reading.e2e.test.ts
```

#### BLE Scanner Service (SPEC 0002)

The `BLEScanner` service wraps `react-native-ble-plx` and provides:
- Device discovery with filtering by name ("Vgate")
- Connection management with 10s timeout
- RSSI signal strength calculation
- Integration with `DeviceStore` for state management

```typescript
// packages/mobile/src/services/ble_scanner.ts
import { BleManager } from 'react-native-ble-plx'
import { useDeviceStore } from '@/store/device_store'

export class BLEScanner {
  private bleManager = new BleManager()

  async scanDevices(): Promise<ScannedDevice[]> {
    // Scan for 30 seconds, filter by "Vgate", return with RSSI
  }

  async connect(deviceId: string): Promise<void> {
    // Connect with 10s timeout, update store
  }

  async disconnect(): Promise<void> {
    // Disconnect and clear state
  }
}
```

#### Device Store (SPEC 0002)

Global state management using Zustand:
- `devices[]`: List of scanned/paired devices
- `selectedDevice`: Currently selected device
- `isConnecting`: Loading state during connection
- `lastConnected`: Timestamp of last successful connection

Ensures only one active device at a time (BR2 rule).

### Shared (`packages/shared/`)

```
src/
├── dto.ts                             ← DTOs (DeviceDTO, SensorDTO, ReadingDTO)
├── entities.ts                        ← Entity type definitions
├── value_objects.ts                   ← VO type definitions
├── constants.ts                       ← PIDs, UDS codes, error codes
├── errors.ts                          ← Error interfaces
├── types.ts                           ← Utility types (Result, Either, etc)
└── utils/
    └── conversions.ts                 ← Hex to decimal, byte parsing
```

---

## Adding a New Adapter

### Example: Adding WiFi Connection Adapter

**Step 1**: Define interface in Core (if not exists)

```typescript
// packages/backend/src/core/interfaces/device_connector.ts
export interface IDeviceConnector {
  connect(address: string): Promise<void>
  disconnect(): Promise<void>
  isConnected(): boolean
  send(data: Buffer): Promise<Buffer>
}
```

**Step 2**: Implement in Infrastructure

```typescript
// packages/backend/src/infrastructure/wifi_connection.ts
import { injectable } from 'inversify'
import { IDeviceConnector } from '@/core/interfaces'

@injectable()
export class WiFiConnection implements IDeviceConnector {
  private socket: WebSocket | null = null
  
  async connect(address: string): Promise<void> {
    this.socket = new WebSocket(`ws://${address}:5000`)
    return new Promise((resolve, reject) => {
      this.socket!.onopen = () => resolve()
      this.socket!.onerror = reject
    })
  }
  
  async disconnect(): Promise<void> {
    if (this.socket) {
      this.socket.close()
      this.socket = null
    }
  }
  
  isConnected(): boolean {
    return this.socket?.readyState === WebSocket.OPEN
  }
  
  async send(data: Buffer): Promise<Buffer> {
    if (!this.isConnected()) {
      throw new Error('WiFi not connected')
    }
    return new Promise((resolve, reject) => {
      const handler = (event: MessageEvent) => {
        this.socket!.removeEventListener('message', handler)
        resolve(Buffer.from(event.data))
      }
      this.socket!.addEventListener('message', handler)
      this.socket!.send(data)
      
      setTimeout(() => reject(new Error('WiFi timeout')), 5000)
    })
  }
}
```

**Step 3**: Register in DI Container

```typescript
// packages/backend/src/di_container.ts
import { Container } from 'inversify'
import { IDeviceConnector } from '@/core/interfaces'
import { BLEConnection } from '@/infrastructure/ble_connection'
import { WiFiConnection } from '@/infrastructure/wifi_connection'
import { TYPES } from '@/types'

const container = new Container()

// Registrar múltiples implementaciones (named)
container.bind<IDeviceConnector>(TYPES.DeviceConnector)
  .to(BLEConnection)
  .whenTargetNamed('ble')

container.bind<IDeviceConnector>(TYPES.DeviceConnector)
  .to(WiFiConnection)
  .whenTargetNamed('wifi')

export { container }
```

**Step 4**: Use in Service (no changes needed!)

```typescript
// packages/backend/src/application/services/scan_service.ts
import { inject, named } from 'inversify'
import { IDeviceConnector } from '@/core/interfaces'

export class ScanService {
  constructor(
    @inject('DeviceConnector')
    @named('ble')
    private bleConnector: IDeviceConnector
  ) {}
  
  async scanWithBLE(address: string) {
    await this.bleConnector.connect(address)
    // ...
  }
}
```

Or use a factory:

```typescript
// src/application/factories/connector_factory.ts
export class ConnectorFactory {
  constructor(private container: Container) {}
  
  getConnector(type: 'ble' | 'serial' | 'wifi'): IDeviceConnector {
    switch (type) {
      case 'ble':
        return this.container.getNamed<IDeviceConnector>(
          TYPES.DeviceConnector, 'ble'
        )
      case 'wifi':
        return this.container.getNamed<IDeviceConnector>(
          TYPES.DeviceConnector, 'wifi'
        )
      default:
        throw new Error(`Unknown connector: ${type}`)
    }
  }
}
```

**Benefits**:
- ✅ `ScanService` no cambia
- ✅ WiFi adapter es completamente independiente
- ✅ Tests pueden mockear `IDeviceConnector` sin conocer WiFi
- ✅ Fácil agregar USB, LTE, etc. en el futuro

---

## SOLID Principles in Coche

### Single Responsibility (SRP)

Cada clase hace **una cosa**:

```typescript
// ✅ CORRECTO
export class BLEConnection implements IDeviceConnector {
  // Solo maneja BLE connection
  async connect(address: string): Promise<void> { }
}

export class UDSHandler implements IProtocolHandler {
  // Solo maneja protocolo UDS
  async openSession(type: string): Promise<void> { }
}

// ❌ INCORRECTO
export class BLEConnection implements IDeviceConnector, IProtocolHandler {
  // Hace dos cosas: connection Y protocol
}
```

### Open/Closed (OCP)

Extensible sin modificar:

```typescript
// ✅ CORRECTO
// Para agregar WiFi, crear nueva clase, no modificar BLEConnection
export class WiFiConnection implements IDeviceConnector { }

// ❌ INCORRECTO
export class BLEConnection implements IDeviceConnector {
  async connect(address: string, protocol?: 'ble' | 'wifi') {
    if (protocol === 'wifi') {
      // ...
    }
  }
}
```

### Liskov Substitution (LSP)

Implementaciones intercambiables:

```typescript
// ✅ CORRECTO
const connector: IDeviceConnector = 
  isBLE ? new BLEConnection() : new WiFiConnection()

await connector.connect(address) // Funciona igual
```

### Interface Segregation (ISP)

Interfaces mínimas:

```typescript
// ✅ CORRECTO
interface IDeviceConnector {
  connect(address: string): Promise<void>
  disconnect(): Promise<void>
  isConnected(): boolean
  send(data: Buffer): Promise<Buffer>
}

// ❌ INCORRECTO
interface IAll {
  connect()
  disconnect()
  send()
  readSensor() // No todos los adaptadores leen sensores
  parseDTC()   // No todos los adaptadores parsean DTCs
}
```

### Dependency Inversion (DI)

Depende de abstracciones, no implementaciones:

```typescript
// ✅ CORRECTO
export class ScanService {
  constructor(
    private connector: IDeviceConnector, // Interfaz
    private parser: ISensorParser        // Interfaz
  ) {}
}

// ❌ INCORRECTO
export class ScanService {
  private connector = new BLEConnection() // Concreto
  private parser = new ODXTranslator()    // Concreto
}
```

---

## Testing Strategy

### Unit Tests

Test **una clase en aislamiento** con mocks de dependencias:

```typescript
// tests/unit/application/services/scan_service.test.ts
import { ScanService } from '@/application/services'
import { mock, when, verify } from 'jest-mock-extended'
import { IDeviceConnector } from '@/core/interfaces'

describe('ScanService', () => {
  let service: ScanService
  let mockConnector: jest.Mocked<IDeviceConnector>
  
  beforeEach(() => {
    mockConnector = mock<IDeviceConnector>()
    service = new ScanService(mockConnector)
  })
  
  it('should connect to device', async () => {
    when(mockConnector.connect).mockResolvedValue(undefined)
    
    await service.scanDevice('AA:BB:CC:DD:EE:FF')
    
    verify(mockConnector.connect).calledWith('AA:BB:CC:DD:EE:FF')
  })
})
```

### Integration Tests

Test **múltiples componentes juntos** (e.g., API + Database):

```typescript
// tests/integration/api.integration.test.ts
describe('GET /health', () => {
  let app: Express.Application
  
  beforeAll(() => {
    app = createApp(container)
  })
  
  it('should return 200 with status ok', async () => {
    const res = await request(app).get('/health')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ status: 'ok' })
  })
})
```

### E2E Tests

Test **flujo completo** (mobile app + backend + device):

```typescript
// tests/e2e/device_scan.e2e.test.ts (Detox for mobile)
describe('Device scan flow', () => {
  beforeAll(async () => {
    await device.launchApp()
  })
  
  it('should discover and connect to BLE device', async () => {
    await element(by.id('scanButton')).tap()
    await waitFor(element(by.text('Vgate iCar Pro')))
      .toBeVisible()
      .withTimeout(5000)
    
    await element(by.text('Vgate iCar Pro')).tap()
    await expect(element(by.text('Connected'))).toBeVisible()
  })
})
```

---

## Naming Conventions

| Type | Convention | Example |
|------|-----------|---------|
| Classes | PascalCase | `BLEConnection`, `UDSHandler` |
| Methods | camelCase | `connectDevice()`, `readSensor()` |
| Properties | camelCase | `deviceAddress`, `sensorValue` |
| Constants | UPPER_SNAKE_CASE | `MAX_RETRY_ATTEMPTS`, `DEVICE_TIMEOUT_MS` |
| Files | snake_case | `ble_connection.ts`, `uds_handler.ts` |
| Interfaces | I + PascalCase | `IDeviceConnector`, `IProtocolHandler` |
| Type Utils | T + PascalCase | `TDeviceId`, `TSensorReading` |
| Enums | PascalCase | `ConnectionStatus`, `ProtocolType` |

---

## Key Commands

```bash
# Install all dependencies
npm install

# Build backend
cd packages/backend && npm run build

# Run backend dev server (hot reload)
cd packages/backend && npm run dev

# Run tests
cd packages/backend && npm run test

# Run tests with coverage
cd packages/backend && npm run test:cov

# Run mobile dev (Expo)
cd packages/mobile && npm start

# Build APK (production)
cd packages/mobile && eas build --platform android

# Docker backend
docker-compose up -d
```

---

## Folder Checklist

When adding new code, verify:

- [ ] **Core logic** goes to `src/core/` (entities, VOs, interfaces)
- [ ] **Implementations** go to `src/infrastructure/`
- [ ] **Business logic** goes to `src/application/`
- [ ] **HTTP handlers** go to `src/api/`
- [ ] **Tests** follow same structure under `tests/`
- [ ] **Imports** flow inward (API ← App ← Core ← Infrastructure)
- [ ] **No hardcoded new** (use DI container)
- [ ] **Interfaces** in Core, implementations elsewhere

---

## References

- [Clean Architecture - Robert C. Martin](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html)
- [SOLID Principles](https://en.wikipedia.org/wiki/SOLID)
- [Inversify.js Documentation](https://inversify.io/)
- [TypeORM Documentation](https://typeorm.io/)
