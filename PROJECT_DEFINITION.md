# PROJECT_DEFINITION — Coche OBD II Scanner

**Versión**: 1.0  
**Fecha**: 2026-07-02  
**Status**: APPROVED (histórico — ver aviso de superación abajo)

---

> ⚠️ **Superado parcialmente (2026-07-21)**: este documento describe el diseño original — backend como hub central, mobile como "thin client" HTTP (§3.4), dashboard web como parte del alcance futuro (§1). El usuario ha decidido desde entonces que **el único producto es la app Android nativa**, sin backend desplegado ni dashboard web (ver `CLAUDE.md` header y `specs/ANDROID_MOBILE_ROADMAP.md`). Se mantiene este documento como registro histórico de las decisiones de stack (TypeScript vs C#, Clean Architecture, DIP) que **siguen vigentes** — solo la topología backend↔mobile↔web (§3.4, §5, §8 Docker/PostgreSQL como servicio) ha cambiado: el backend hoy es fuente de lógica que se copia a mobile, no un servicio corriendo.

---

## 1. Visión del Proyecto

**Misión**: Crear una plataforma universal de diagnóstico OBD II que democratice el acceso a datos de vehículos, permitiendo:
- ✅ Lectura de sensores en tiempo real (presión, corriente, temperatura)
- ✅ Análisis de fallas (DTCs) con árbol de decisión inteligente
- ✅ Diagnóstico profundo HVAC (CE 561/2006 compliance no aplica, pero arquitectura extensible)
- ✅ Uso desde Android, sin necesidad de software privado (VW, Bosch)

**Alcance MVP** (Fase 1):
- Backend API REST (Node.js + Express)
- Conexión Vgate iCar Pro (Bluetooth 4.0)
- Lectura sensores HVAC Seat Ibiza MQB A0
- APK Android básica (React Native + Expo)
- Persistencia PostgreSQL

**Alcance Futuro** (Fase 2+):
- Soporte multi-OEM (Bosch, Delphi)
- UI web avanzada (dashboard, históricos)
- Análisis predictivo (ML)
- Integración CAN directo (no solo OBD)

---

## 2. Stack Técnico Justificado

### ¿Por qué TypeScript (NO C# .NET)?

| Criterio | TypeScript | C# .NET | Ganador |
|----------|-----------|---------|---------|
| **OBD II maduro** | ✅ python-obd equivalente | ❌ Pocas librerías | **TS** |
| **Exportable Android** | ✅ React Native native | ❌ MAUI, Xamarin deprecated | **TS** |
| **Un solo lenguaje** | ✅ Backend + mobile | ❌ 2 lenguajes | **TS** |
| **UDS/CAN puro** | ✅ Fácil implementar | ✅ Fácil implementar | TIE |
| **BLE libraries** | ✅ react-native-ble-plx | ⚠️ Menos maduro | **TS** |
| **Curva aprendizaje** | ✅ JS con tipos | ⚠️ Más verboso | **TS** |
| **Producción crítica** | ⚠️ Node.js, pero serverless ready | ✅ .NET robusto | TIE |

**Decisión**: TypeScript gana en flexibilidad, exportabilidad y madurez de librerías OBD II.

### ¿Por qué Monorepo (Lerna + Yarn Workspaces)?

```
Ventajas:
✅ Código compartido (DTOs, types) sin publicar a npm
✅ Sincronización de versiones automática
✅ CI/CD unificado (una repo = un flujo)
✅ Refactor cross-package fácil
✅ DevX: un npm install, todos los packages listos

Alternativas rechazadas:
❌ Separate repos: duplicación de DTOs, CI complicado
❌ npm packages privados: overhead de versionado
```

---

## 3. Decisiones Arquitectónicas

### 3.1 Clean Architecture + DDD

**Por qué**:
- ✅ Domain logic separada de infraestructura (cambiamos BLE → serial sin tocar core)
- ✅ Testeable (mocks de interfaces)
- ✅ Escalable (agregar OEM es agregar un adapter)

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

// Inyectamos en DI container
container.bind<IDeviceConnector>('DeviceConnector')
  .to(BLEConnection)  // O SerialConnection
```

**Ventaja**: Si mañana VGate cambia protocolo, solo reemplazamos `BLEConnection`, no `ScanService`.

### 3.3 Database: PostgreSQL (Backend) + SQLite (Mobile)

| Aspecto | PostgreSQL | SQLite | Decisión |
|--------|-----------|--------|----------|
| **Backend** | ✅ Escalable, relaciones complejas | ❌ Single-file | **PostgreSQL** |
| **Mobile** | ⚠️ Requiere server | ✅ Embebida, offline-first | **SQLite** |

```
Backend: PostgreSQL
  ├─ Almacena históricos, configuración, usuarios
  └─ TypeORM migrations
  
Mobile: SQLite (react-native-sqlite-storage)
  ├─ Cache local de sensores
  ├─ Históricos offline
  └─ Sincronización a PostgreSQL vía API
```

### 3.4 Comunicación Backend ↔ Mobile

```
Mobile (React Native)
    ↓ HTTP/REST (axios)
Backend (Express)
    ↓ Adapters (BLE, Serial, UDS)
Device (Vgate iCar Pro)
    ↓ CAN Bus
Vehicle (Seat Ibiza)
```

**Por qué NO hacer mobile conecte directo a BLE**:
- ❌ Lógica duplicada (UDS protocol en backend + mobile)
- ❌ Difícil mantener sincronización
- ✅ Centralizar lógica en backend, mobile es thin client

---

## 4. Mappeo de Requisitos Técnicos

### Conexión Física (Vgate iCar Pro)

```typescript
// infrastructure/ble_connection.ts
interface BLEConfig {
  deviceName: string      // "Vgate iCar Pro"
  serviceUUID: string     // BLE service UUID
  rxCharacteristic: string
  txCharacteristic: string
  baudRate: 500           // kbps para CAN
}

class BLEConnection implements IDeviceConnector {
  async connect(address: string): Promise<void>
  async send(data: Buffer): Promise<Buffer>  // Para UDS frames
  async disconnect(): Promise<void>
}
```

### Protocolo UDS (ISO 14229)

```typescript
// infrastructure/uds_handler.ts
class UDSHandler implements IProtocolHandler {
  // Envía: 10 03 (extended diagnostic session)
  async openExtendedSession(): Promise<void>
  
  // Lee sensor: IDE00193 (presión refrigerante)
  async readDataByIdentifier(did: string): Promise<Buffer>
  
  // Maneja errores: 7F 22 31, 4E 4F 20 44
  async handleNegativeResponse(response: Buffer): Promise<void>
}
```

### Conversión de Valores (ODX)

```typescript
// infrastructure/odx_translator.ts
class ODXTranslator {
  // Mapeo: IDE00193 → presión en bar
  private formulas = {
    IDE00193: (bytes: Buffer) => {
      // Fórmula: (byte[0] * 0.5) + 0 = presión en bar
      return (bytes[0] * 0.5)
    },
    IDE00201: (bytes: Buffer) => {
      // Fórmula: byte[0] = corriente en mA
      return bytes[0]
    }
  }
  
  translate(did: string, rawBytes: Buffer): number {
    return this.formulas[did](rawBytes)
  }
}
```

### Árbol de Decisión (HVAC Diagnostics)

```typescript
// application/services/hvac_analyzer.ts
class HVACAnalyzer {
  analyze(presion: number, corriente: number, estado: boolean): DiagnosticResult {
    // Lógica: Si P < 2 → fuga, Si P > 25 → fallo ventilador, etc.
    if (presion < 2) return { fault: 'LEAK_DETECTED', severity: 'HIGH' }
    if (presion > 25) return { fault: 'FAN_FAILURE', severity: 'CRITICAL' }
    if (estado && corriente === 0) return { fault: 'VALVE_STUCK', severity: 'MEDIUM' }
    return { fault: 'HEALTHY', severity: 'NONE' }
  }
}
```

---

## 5. API REST (Backend)

### Endpoints Principales

```
GET    /api/devices              ← Dispositivos emparejados
POST   /api/devices/:id/connect  ← Conectar Vgate
GET    /api/devices/:id/sensors  ← Listar sensores disponibles
GET    /api/sensors/:id/readings ← Lectura en tiempo real
GET    /api/diagnostics          ← Histórico de fallas
POST   /api/diagnostics/scan     ← Iniciar escaneo completo
```

### Ejemplo Response

```json
GET /api/sensors/IDE00193/readings

{
  "sensor_id": "IDE00193",
  "name": "Presión Refrigerante",
  "value": 12.5,
  "unit": "bar",
  "timestamp": "2026-07-02T10:30:45Z",
  "status": "OK",
  "normal_range": [5, 16]
}
```

---

## 6. Mobile App (React Native + Expo)

### Screens Principales

```
HomeScreen
  ├─ Estado de conexión
  ├─ Botón "Escanear"
  └─ Últimas lecturas

DevicesScreen
  ├─ Lista de VGates emparejados
  ├─ Búsqueda BLE
  └─ Historial de conexiones

SensorScreen
  ├─ Gráficos en tiempo real (presión, corriente)
  ├─ Alertas HVAC
  └─ Históricos (último 1h)

DiagnosticsScreen
  ├─ DTCs encontrados
  ├─ Árbol de decisión visual
  └─ Recomendaciones de reparación
```

### Exportación a APK

```bash
# Desarrollo (Expo Go)
cd packages/mobile && npm start

# Producción (EAS Build → APK)
cd packages/mobile && eas build --platform android
# Genera: coche-app.apk (instalable en cualquier Android)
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

# Output: coche-app.apk (distributable a Play Store o APK directo)
```

---

## 9. Security & Compliance

### Data Sensitivity

```typescript
// Core values (NO PII)
- Sensor readings (presión, corriente) ✅ Safe to store
- Vehicle identifiers (VIN, license plate) ⚠️ Encrypt at rest
- Device logs (timestamps) ✅ Safe

// Mobile ↔ Backend
- Use HTTPS only (Express + helmet middleware)
- API key auth (Bearer token)
- SQLite encryption on mobile (SQLCipher)
```

### Privacy

```typescript
// No enviamos a terceros sin consentimiento
// Históricos locales por defecto
// Cloud sync es opt-in (future)
```

---

## 10. Success Criteria (MVP)

- [ ] Backend conecta Vgate iCar Pro vía BLE
- [ ] Lee sensor IDE00193 (presión) correctamente
- [ ] Interpreta códigos UDS (10 03, 7F 22 31, etc.)
- [ ] Android APK instalable en cualquier teléfono
- [ ] Mobile muestra gráfico de presión en tiempo real
- [ ] Tests > 80% cobertura (backend)
- [ ] Documentación web completa

---

## 11. Timeline (Indicativo)

```
Semana 1:
  - SPEC 0001: Scaffolding (estructura + DI)
  - SPEC 0002: BLE Connection Manager

Semana 2:
  - SPEC 0003: UDS Protocol Handler
  - SPEC 0004: ODX Translator

Semana 3:
  - SPEC 0005: Sensor Data Service
  - SPEC 0006: HVAC Analyzer

Semana 4:
  - SPEC 0007: React Native App Scaffold
  - SPEC 0008: Sensor UI Components

Semana 5:
  - SPEC 0009: API Integration (mobile ↔ backend)
  - Testing & Bug fixes

Semana 6:
  - SPEC 0010: APK Build & Distribution
  - Production deployment
```

---

## 12. Referencias & Recursos

- **CAN Bus**: ISO 15765-4, 15765-2
- **UDS Protocol**: ISO 14229-1 (Diagnostic Services)
- **OBD-II**: ISO 15031-5 (PID definitions)
- **Vgate iCar Pro**: Datasheet (BLE UUID mapping)
- **React Native**: https://reactnative.dev/
- **Expo**: https://expo.dev/
- **TypeORM**: https://typeorm.io/
- **Express.js**: https://expressjs.com/

---

**Aprobado por**: LLM Orchestration System  
**Próximo documento**: SPEC 0001: ArchitectureFoundation
