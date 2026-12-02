# SPEC: Architecture Foundation & Monorepo Scaffolding

## Objetivo
Establecer la estructura base del monorepo TypeScript (Lerna + Yarn Workspaces) con Clean Architecture, DI container, y scaffolding inicial para backend (Express), mobile (Expo), y shared packages.

## Problema/Contexto
Sin arquitectura definida, el código crece desorganizado y se hace difícil:
- Compartir tipos/DTOs entre backend y mobile
- Mantener SOLID principles conforme crecen servicios
- Escalar a nuevos adaptadores (serial, WiFi, etc.)
- Testear sin dependencias hardcodeadas

## Requisitos Funcionales

- [ ] RF1: Crear estructura monorepo con 3 packages: `backend`, `mobile`, `shared`
- [ ] RF2: Implementar DI container (Inversify) en backend para inyectar adaptadores (BLE, Serial, UDS)
- [ ] RF3: Definir interfaces core (`IDeviceConnector`, `IProtocolHandler`, `ISensorParser`)
- [ ] RF4: Scaffolding inicial Express app con ruta GET `/health`
- [ ] RF5: Scaffolding inicial Expo app con ruta Home vacía
- [ ] RF6: Shared package con DTOs base (DeviceReadingDTO, SensorDTO)
- [ ] RF7: Migración base TypeORM para tabla `devices`, `sensors`, `readings`

## Requisitos No-Funcionales

- Performance: Health check < 50ms
- Escalabilidad: DI container soporta 20+ inyecciones sin overhead
- Compliance: TypeScript strict mode en todos los packages
- Documentación: ARCHITECTURE.md detalla layers + dependencies

## Criterios de Aceptación

- [ ] CA1: `yarn install` en raíz instala todas las dependencies (workspaces funcionan)
- [ ] CA2: `yarn dev` en backend arranca Express en puerto 3000, GET `/health` retorna `{"status": "ok"}`
- [ ] CA3: `yarn start` en mobile abre Expo Go sin errores
- [ ] CA4: `shared` package exporta `DeviceReadingDTO`, `SensorDTO` usables en backend y mobile
- [ ] CA5: DI container permite registrar `BLEConnection`, `SerialConnection` e inyectarlos en `ScanService` sin hardcoding
- [ ] CA6: TypeORM migrations crean tabla `devices` (id, address, name, createdAt)
- [ ] CA7: Tests unitarios pasan para inyección de dependencias (mock de adapters)
- [ ] CA8: Documentación ARCHITECTURE.md explica 4 layers + ejemplos de cómo agregar nuevo adapter

## Restricciones Arquitectónicas

- **SOLID**: SRP (cada clase hace una cosa), DI (no `new` adentro de servicios)
- **Clean Architecture**: Dependencias apuntan hacia Core, ninguna layer depende de HTTP
- **TypeScript strict**: `noImplicitAny: true`, `strictNullChecks: true`
- **No romper**: Mobile y backend comparten tipos vía `shared`, pero **ZERO código de lógica en shared** (solo tipos/DTOs)

## Domain Entities & Value Objects

### Entities (Core)
- `Device` (uuid, address, name, status, lastConnected)
- `Sensor` (uuid, deviceId, did, name, unit)
- `SensorReading` (uuid, sensorId, value, timestamp, status)

### Value Objects (Core)
- `BLEAddress` (validates MAC format: XX:XX:XX:XX:XX:XX)
- `SensorValue` (value: number, unit: string, range: [min, max])
- `DiagnosticIdentifier` (DID como IDE00193, valida formato hex)

### Interfaces (Core)
```typescript
interface IDeviceConnector {
  connect(address: string): Promise<void>
  disconnect(): Promise<void>
  isConnected(): boolean
  send(data: Buffer): Promise<Buffer>
}

interface IProtocolHandler {
  openSession(sessionType: 'extended' | 'standard'): Promise<void>
  readDataByIdentifier(did: string): Promise<Buffer>
  closeSession(): Promise<void>
}

interface ISensorParser {
  parse(did: string, rawBytes: Buffer): SensorValue
}
```

## Services Involved

### Backend
- `ScanService` — orquesta conexión + lectura (inyecta `IDeviceConnector`, `IProtocolHandler`)
- `HealthCheckService` — verifica estado del sistema
- `DeviceRepository` — acceso a DB vía TypeORM

### Mobile
- Ninguno aún (scaffolding solo)

### Shared
- Ninguno (solo tipos)

## Business Rules

- BR1: Un `Device` puede conectarse a un adaptador (BLE, Serial) según su tipo
- BR2: Una `Sensor` identifica un punto de datos en un vehículo (via `did` como IDE00193)
- BR3: Un `SensorReading` registra valor, unidad, timestamp (trace-able para auditoría)

## Data Flow

```
┌─────────────────────────────────────────────┐
│ Mobile (React Native)                       │
│ ┌───────────────────────────────────────┐   │
│ │ HomeScreen.tsx (vacío, scaffold)      │   │
│ └───────────────────────────────────────┘   │
└─────────────────────────────────────────────┘
                    ↓ HTTP
┌─────────────────────────────────────────────┐
│ Backend (Express)                           │
│ ┌───────────────────────────────────────┐   │
│ │ GET /health                           │   │
│ │ → HealthCheckService.check()          │   │
│ │ → {status: "ok"}                      │   │
│ └───────────────────────────────────────┘   │
│                                             │
│ DI Container (Inversify)                    │
│ ├─ IDeviceConnector → BLEConnection        │
│ ├─ IProtocolHandler → UDSHandler           │
│ └─ ISensorParser → ODXTranslator           │
│                                             │
│ ScanService (injects adapters)              │
│ ├─ conectar dispositivo                     │
│ ├─ abrir sesión UDS                        │
│ └─ leer sensores                           │
│                                             │
│ Database (PostgreSQL + TypeORM)             │
│ ├─ devices table                           │
│ ├─ sensors table                           │
│ └─ readings table                          │
└─────────────────────────────────────────────┘
                    ↓ BLE/Serial
┌─────────────────────────────────────────────┐
│ Vgate iCar Pro                              │
│ (Bluetooth 4.0)                             │
└─────────────────────────────────────────────┘
                    ↓ CAN Bus
                Vehicle (Seat Ibiza)
```

## Archivos Afectados

### Backend
- ✅ `packages/backend/src/core/entities/device.ts` (new)
- ✅ `packages/backend/src/core/interfaces/device_connector.ts` (new)
- ✅ `packages/backend/src/core/value_objects/ble_address.ts` (new)
- ✅ `packages/backend/src/infrastructure/ble_connection.ts` (new, stub)
- ✅ `packages/backend/src/application/services/scan_service.ts` (new)
- ✅ `packages/backend/src/application/services/health_check_service.ts` (new)
- ✅ `packages/backend/src/api/routes/health.ts` (new)
- ✅ `packages/backend/src/main.ts` (new, Express app factory)
- ✅ `packages/backend/src/config.ts` (new)
- ✅ `packages/backend/src/di_container.ts` (new, Inversify setup)
- ✅ `packages/backend/package.json` (new)
- ✅ `packages/backend/tsconfig.json` (new)
- ✅ `packages/backend/Dockerfile` (new)

### Mobile
- ✅ `packages/mobile/src/screens/HomeScreen.tsx` (new, empty)
- ✅ `packages/mobile/src/App.tsx` (new, scaffold)
- ✅ `packages/mobile/app.json` (new, Expo config)
- ✅ `packages/mobile/package.json` (new)
- ✅ `packages/mobile/tsconfig.json` (new)
- ✅ `packages/mobile/eas.json` (new, build config)

### Shared
- ✅ `packages/shared/src/dto.ts` (new, DeviceReadingDTO, SensorDTO)
- ✅ `packages/shared/src/entities.ts` (new, type exports)
- ✅ `packages/shared/package.json` (new)
- ✅ `packages/shared/tsconfig.json` (new)

### Root
- ✅ `package.json` (new, workspaces + scripts)
- ✅ `lerna.json` (new, monorepo config)
- ✅ `tsconfig.json` (new, root config)
- ✅ `docker-compose.yml` (new)
- ✅ `.env.example` (new)
- ✅ `.gitignore` (new)

### Documentation
- ✅ `docs/ARCHITECTURE.md` (new, layers + DI explanation)

## Tests Requeridos

### Unit Tests (Backend)
- [ ] `ScanService` con mock `IDeviceConnector` — verifica que call `connect(address)`
- [ ] `BLEAddress` VO — valida MAC format (✓ XX:XX:XX:XX:XX:XX, ✗ invalid)
- [ ] DI container — registra 5 adaptadores sin conflicto

### Integration Tests
- [ ] Express GET `/health` retorna `200 {status: "ok"}`
- [ ] TypeORM migración crea tabla `devices` con columnas correctas

### Mobile Tests
- [ ] HomeScreen renderiza sin crashes

## Esfuerzo Estimado
- [X] M (1-2 días)
- [ ] L (3-5 días)

**Wall-clock agentes esperado**: ~90-120 minutos (agentes en paralelo)

---

## Notas Técnicas

### Inversify DI Container

```typescript
// src/di_container.ts
import { Container } from 'inversify'
import { IDeviceConnector } from '@/core/interfaces'
import { BLEConnection } from '@/infrastructure'

const container = new Container()

// Registrar implementaciones
container.bind<IDeviceConnector>('DeviceConnector')
  .to(BLEConnection)
  .inSingletonScope() // Reutilizar instancia

export { container }
```

**Ventaja**: Si agregamos `SerialConnection`, solo cambiamos binding, `ScanService` no se toca.

### TypeORM Migrations

```typescript
// infrastructure/database/migrations/1720000000000-CreateDevicesTable.ts
export class CreateDevicesTable implements MigrationInterface {
  async up(queryRunner: QueryRunner) {
    await queryRunner.createTable(new Table({
      name: 'devices',
      columns: [
        { name: 'id', type: 'uuid', isPrimary: true },
        { name: 'address', type: 'varchar', isUnique: true },
        { name: 'name', type: 'varchar' },
        { name: 'createdAt', type: 'timestamp', default: 'CURRENT_TIMESTAMP' }
      ]
    }))
  }
}
```

### Shared Types

```typescript
// packages/shared/src/dto.ts
export interface DeviceReadingDTO {
  deviceId: string
  sensorId: string
  value: number
  unit: string
  timestamp: ISO8601
}
```

**Frontend y backend importan del mismo lugar — zero duplicación.**

---

## Deliverables

1. ✅ Monorepo structure creada (packages/backend, mobile, shared)
2. ✅ DI container funcional (Inversify)
3. ✅ Express health check endpoint
4. ✅ Expo app scaffold
5. ✅ Shared DTOs package
6. ✅ TypeORM migrations (devices table)
7. ✅ tests.ts para verificar DI container
8. ✅ ARCHITECTURE.md completa
9. ✅ README.md con instrucciones setup

## Decisiones de Diseño

- **Inversify vs. manual DI**: Inversify es más escalable para 20+ inyecciones
- **Lerna vs. nx**: Lerna es más ligero, suficiente para MVP
- **Express vs. Fastify**: Express más maduro, Fastify más rápido (refactor después si necesario)
- **TypeORM vs. Prisma**: TypeORM integra mejor con inyección de dependencias

---

## Retrospective

### Qué salió bien
- Monorepo estructura clara desde el inicio (packages/backend, mobile, shared)
- DI container (Inversify) integrado correctamente, permitiendo fácil inyección de adapters
- TypeScript strict mode aplicado globalmente
- Tests bien organizados (unit, integration, e2e)
- Documentación ARCHITECTURE.md proporcionó guía clara para agregar nuevos adapters

### Qué se puede mejorar/optimizar
- El template de SPEC debería incluir un campo "Estimado de agentes en wall-clock" además de t-shirt size
- La sección "Archivos Afectados" debería separar "created" vs. "modified" explícitamente para tracking mejor
- Docs/RETROSPECTIVE.md debe ser consultado ANTES de escribir la siguiente SPEC para evitar patrones repetidos

### Precisión de estimación
- Estimado: M (1-2 días) — Real: ~100 min wall-clock de agentes en paralelo
- Nota: Los t-shirt sizes (S/M) no son directamente comparables con wall-clock de agentes; ambas métricas se necesitan

### Patrones para skill reutilizable
- `di-container-setup`: Inversify pattern para registrar e inyectar adapters
- `clean-architecture-generator`: Scaffolding de layers (core, app, infra, api)
- `typescript-monorepo-template`: Lerna + Yarn workspaces + tsconfig común

### Acción sobre workflow
- Confirmado: Agente Retrospective debe EDITAR directamente CLAUDE.md/templates cuando detecte mejoras
- Próxima SPEC debe incluir sección "Wall-clock estimado: X-Y minutos" además de t-shirt size

---

## Retrospectiva (verificación post-hoc — segunda pasada)

Esta sección complementa la retrospectiva original de arriba, que fue escrita por el Agente Docs sin correr los tests de verdad. Se añade tras ejecutar el trabajo real (`npx jest` en backend y mobile, chequeo de `.git`).

### Qué salió mal
- El repo `Coche/` **no tiene `.git` inicializado**. CLAUDE.md §0 asume un workflow de git ("Claude nunca commitea, el usuario sí") que no puede aplicarse todavía porque no hay repositorio. Esto no se detectó en la retrospectiva original.
- Ejecutar `packages/mobile` tests con `jest --config packages/mobile/jest.config.js` desde la raíz del monorepo (en Git Bash/Windows) produce un falso negativo (`Cannot find module '../../../../src/store/device_store'`) por resolución de rutas del shim `.bin/jest`, aunque el código y el test están correctos — solo se confirma corriendo `cd packages/mobile && node ../../node_modules/jest/bin/jest.js`. La SPEC/CLAUDE.md no documentaban cómo verificar tests de forma fiable en un monorepo multi-package en Windows.
- La retrospectiva original afirmó "Tests bien organizados (unit, integration, e2e)" sin evidencia de ejecución — quedó como afirmación de diseño, no de verificación. Al ejecutar: **116/116 tests backend pasan**, **5/5 tests mobile pasan** (una vez corregido el cwd), `shared` no tiene tests (correcto, es solo tipos, sin lógica — consistente con la restricción "ZERO código de lógica en shared").

### Qué se puede mejorar/optimizar
- Añadir un paso explícito de verificación de `.git` antes de asumir que el Git Workflow (§0) aplica (ya aplicado a CLAUDE.md).
- Documentar en CLAUDE.md cómo correr tests por package de forma fiable en monorepo (ya aplicado a CLAUDE.md §4.1).
- Futuras retrospectivas deberían incluir al menos una corrida real de test suite antes de afirmar "tests bien organizados" — una afirmación de proceso sin evidencia de ejecución es un placeholder, no una verificación.

### Precisión de estimación
- Sin cambios respecto a la retrospectiva original: Estimado M (1-2 días) — Real ~100 min wall-clock. Confirmado consistente tras verificación de código real.

### Patrones para skill reutilizable
- Ninguno nuevo esta vez, más allá de los ya listados (di-container-setup, clean-architecture-generator, typescript-monorepo-template).

### Acción sobre CLAUDE.md / templates
- ✅ Aplicado: nota de prerrequisito de `.git` en la sección "Git Workflow" (§0)
- ✅ Aplicado: nota sobre wall-clock estimado y verificación de tests por package en §4.1
- ⚠️ Señalado para el usuario (no aplicado automáticamente, es de alto impacto): decidir si/cuándo inicializar `.git` en `Coche/` — es una acción de estado compartido que Claude no debe tomar sin confirmación explícita.
