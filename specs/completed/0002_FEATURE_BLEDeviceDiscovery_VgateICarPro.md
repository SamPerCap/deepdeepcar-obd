# SPEC: BLE Device Discovery & Pairing (Vgate iCar Pro)

## Objetivo
Implementar descubrimiento y emparejamiento de dispositivos BLE (Vgate iCar Pro) en la aplicación móvil, permitiendo al usuario conectarse a su dispositivo OBD y guardarlo automáticamente para futuras conexiones.

## Problema/Contexto
Sin esta feature, el usuario no puede conectar su dispositivo Vgate iCar Pro a la app. Es la puerta de entrada para todas las lecturas de sensores posteriores. El usuario necesita:
1. Descubrir dispositivos BLE disponibles (escaneo)
2. Seleccionar Vgate iCar Pro de la lista
3. Emparejar automáticamente
4. Guardar el dispositivo para reconectar sin rescannear

## Requisitos Funcionales

- [ ] RF1: Escanear dispositivos BLE en rango (máx 30 segundos)
- [ ] RF2: Filtrar por nombre "Vgate iCar" (ignorar otros)
- [ ] RF3: Mostrar lista de dispositivos encontrados en UI (nombre, RSSI)
- [ ] RF4: Al seleccionar dispositivo, conectar vía BLE
- [ ] RF5: Guardar dispositivo emparejado en BD (Device entity)
- [ ] RF6: Permitir reconectar a dispositivos guardados sin rescannear
- [ ] RF7: Mostrar estado de conexión (conectando, conectado, desconectado)
- [ ] RF8: Manejar errores: timeout, dispositivo offline, rechazo emparejamiento

## Requisitos No-Funcionales

- Performance: Escaneo completa en < 30 segundos
- Consumo: Escaneo usa BLE low-energy (no drena batería rápido)
- UX: Interfaz limpia, estados claros (loading, success, error)
- Compatibilidad: Funciona en Android 8.0+
- Escalabilidad: Guardar múltiples dispositivos (lista de favoritos)

## Criterios de Aceptación

- [ ] CA1: Escaneo encuentra dispositivo Vgate iCar Pro en 30 segundos
- [ ] CA2: Lista muestra nombre y RSSI del dispositivo
- [ ] CA3: Al seleccionar, conecta vía BLE (timeout 10 segundos)
- [ ] CA4: Conexión exitosa → estado "Conectado" + icono verde
- [ ] CA5: Dispositivo se guarda en BD (Device entity creada)
- [ ] CA6: Próxima vez que abre app, puede reconectar sin rescannear
- [ ] CA7: Error de conexión muestra mensaje claro (timeout, rechazado, etc.)
- [ ] CA8: Tests: escaneo, selección, conexión, persistencia cubiertas

## Restricciones Arquitectónicas

- **SOLID**: BLE scanning en servicio inyectable (IDeviceConnector ya existe)
- **Clean Arch**: UI (mobile) → Services (application) → Repository (persistence)
- **No romper**: No modificar IDeviceConnector (usar para conexión, no para scan)
- **DI**: BLE adapter inyectado, no hardcodeado en componente

## Domain Entities & Value Objects

### Entities
- `Device` (existente, actualizar)
  - id (uuid)
  - address (MAC BLE: XX:XX:XX:XX:XX:XX)
  - name (string: "Vgate iCar Pro")
  - type (enum: BLE | Serial | WiFi)
  - isConnected (boolean)
  - lastConnected (timestamp)
  - createdAt (timestamp)

### Value Objects
- `BLEAddress` (existente desde SPEC 0001, validar XX:XX:XX:XX:XX:XX)
- `DeviceSignal` (new: RSSI en dBm, ej: -45)
  - value (number, -100 a 0)
  - strength (enum: Weak, Fair, Good, Excellent)

## Services Involved

### Mobile (React Native)
- `BLEScanner` service → escanea dispositivos
- `DeviceStore` (Zustand) → estado global de conexión
- `useConnection` hook → maneja conexión/reconexión

### Backend (Express)
- `DeviceRepository` → guardaDispositivo(), obtenerDispositivos()
- `DeviceService` (application) → orquesta BD
- `GET /api/devices` → lista guardados
- `POST /api/devices/:id/reconnect` → reconectar

## Business Rules

- BR1: Solo mostrar dispositivos con nombre que contiene "Vgate" (filtro)
- BR2: Máximo 1 dispositivo activo a la vez (desconectar si hay otro)
- BR3: Guardar automáticamente al conectar exitosamente
- BR4: No permitir duplicados (si ya existe MAC, actualizar en lugar de crear)
- BR5: Timeout de conexión: 10 segundos (si no conecta, error)

## Data Flow

```
┌─────────────────────────────────────────────────┐
│ Mobile (React Native)                          │
│ ┌───────────────────────────────────────────┐   │
│ │ DevicesScreen.tsx                         │   │
│ │ ┌─ Button: "Escanear dispositivos"      │   │
│ │ └─ Lista: [Vgate iCar Pro (-45 dBm)]    │   │
│ └───────────────────────────────────────────┘   │
│            ↓ Al seleccionar                     │
│ ┌───────────────────────────────────────────┐   │
│ │ BLEScanner.connect(address)                │   │
│ │ ├─ Conectar vía react-native-ble-plx      │   │
│ │ ├─ Esperar 10 segundos                    │   │
│ │ └─ Emit evento: "connected"               │   │
│ └───────────────────────────────────────────┘   │
│            ↓ Éxito                              │
│ ┌───────────────────────────────────────────┐   │
│ │ HTTP POST /api/devices                    │   │
│ │ Body: { address, name, type: "BLE" }    │   │
│ └───────────────────────────────────────────┘   │
│            ↓                                    │
┌─────────────────────────────────────────────────┐
│ Backend (Express + PostgreSQL)                  │
│ ┌───────────────────────────────────────────┐   │
│ │ DeviceRepository.save(device)              │   │
│ │ ├─ Crea Device entity                     │   │
│ │ └─ Persiste en BD                         │   │
│ └───────────────────────────────────────────┘   │
│            ↓                                    │
│ ┌───────────────────────────────────────────┐   │
│ │ GET /api/devices → [{ id, address, ... }]│   │
│ │ (Próxima vez: lista para reconectar)     │   │
│ └───────────────────────────────────────────┘   │
└─────────────────────────────────────────────────┘
                    ↓ BLE
              Vgate iCar Pro
              (Bluetooth 4.0)
```

## Archivos Afectados

### Backend
- ✅ `packages/backend/src/api/routes/devices.ts` (update: POST create)
- ✅ `packages/backend/src/application/services/device_service.ts` (new)
- ✅ `packages/backend/src/infrastructure/database/models.ts` (update Device)

### Mobile
- ✅ `packages/mobile/src/screens/DevicesScreen.tsx` (new: escaneo + lista)
- ✅ `packages/mobile/src/services/ble_scanner.ts` (new: react-native-ble-plx)
- ✅ `packages/mobile/src/store/device_store.ts` (update: estado conexión)
- ✅ `packages/mobile/src/hooks/useConnection.ts` (new: auto-reconnect logic)
- ✅ `packages/mobile/src/components/DeviceList.tsx` (new: UI lista)
- ✅ `packages/mobile/src/navigation/RootNavigator.tsx` (update: add DevicesScreen)

### Shared
- ✅ `packages/shared/src/dto.ts` (update: DeviceDTO)

## Tests Requeridos

### Backend Unit Tests
- [ ] DeviceService.createDevice() → Device guardado en BD
- [ ] DeviceService.getDevices() → lista ordenada por lastConnected
- [ ] Device.isDuplicate() → no crear si MAC ya existe
- [ ] BLEAddress validation → rechazar MACs inválidas

### Backend Integration Tests
- [ ] POST /api/devices → 201, Device creado
- [ ] POST /api/devices (duplicado) → 409 Conflict
- [ ] GET /api/devices → 200, array de devices
- [ ] GET /api/devices/:id → 200, device específico

### Mobile Unit Tests
- [ ] BLEScanner.scan() → emite lista de dispositivos
- [ ] BLEScanner.connect(address) → conecta exitosamente
- [ ] BLEScanner.connect() timeout → error después 10s
- [ ] DeviceStore → actualiza estado global

### Mobile E2E Tests (Detox)
- [ ] Abrir DevicesScreen → sin errores
- [ ] Botón "Escanear" → inicia escaneo (show loading)
- [ ] Seleccionar dispositivo → muestra "Conectando..."
- [ ] Conexión exitosa → estado "Conectado" + verde

## Esfuerzo Estimado
- [X] M (1-2 días)
- [ ] L (3-5 días)

**Wall-clock agentes esperado**: ~120-150 minutos (paralelo)

---

## Notas Técnicas

### React Native BLE Library

```typescript
// packages/mobile/src/services/ble_scanner.ts
import { BleManager } from 'react-native-ble-plx'

const bleManager = new BleManager()

export async function scanDevices(): Promise<Device[]> {
  const devices = await bleManager.startDeviceScan(
    null,  // UUIDs (null = all)
    { allowDuplicates: false },
    async (error, scannedDevice) => {
      if (error) throw error
      if (scannedDevice.name?.includes('Vgate')) {
        return scannedDevice  // Filtrar por nombre
      }
    }
  )
  
  // Stop scan después de 30 segundos
  setTimeout(() => bleManager.stopDeviceScan(), 30000)
  
  return devices
}

export async function connect(deviceId: string): Promise<void> {
  const device = await bleManager.connectToDevice(deviceId, {
    timeout: 10000  // 10 segundos
  })
  await device.discoverAllServicesAndCharacteristics()
}
```

### Device Entity (TypeORM Update)

```typescript
// packages/backend/src/infrastructure/database/models.ts
import { Entity, Column, PrimaryColumn } from 'typeorm'

@Entity('devices')
export class DeviceEntity {
  @PrimaryColumn('uuid')
  id: string

  @Column('varchar', { length: 17 })  // MAC address
  address: string

  @Column('varchar')
  name: string

  @Column('enum', { enum: ['BLE', 'Serial', 'WiFi'] })
  type: 'BLE' | 'Serial' | 'WiFi'

  @Column('boolean', { default: false })
  isConnected: boolean

  @Column('timestamp', { nullable: true })
  lastConnected: Date

  @Column('timestamp')
  createdAt: Date
}
```

### Zustand Store

```typescript
// packages/mobile/src/store/device_store.ts
import create from 'zustand'

export const useDeviceStore = create((set) => ({
  devices: [],
  selectedDevice: null,
  isConnecting: false,
  
  setDevices: (devices) => set({ devices }),
  selectDevice: (device) => set({ selectedDevice: device }),
  setConnecting: (state) => set({ isConnecting: state }),
  
  addDevice: (device) => set((state) => ({
    devices: [...state.devices, device]
  }))
}))
```

## Decisiones de Diseño

- **react-native-ble-plx**: Librería madura, soporta BLE 4.0, community activa
- **Filtro por nombre**: Evita mostrar otros dispositivos BLE que no sean relevantes
- **Timeout 10s**: Balance entre UX (espera razonable) y error rápido
- **BD en backend**: Fuente de verdad centralizada, permite multi-device en futuro
- **Store Zustand**: Estado global simple, mejor que Redux para este caso

## Retrospective

_(Completada por Agente Retrospective post-implementación — verificación real ejecutada, no solo lectura de código)_

### Verificación ejecutada

- Backend: `packages/backend` → `../../node_modules/.bin/jest.cmd --silent` (invocado directamente, NO `npx jest` desde la raíz — ver gap de tooling abajo) → **131/131 tests PASS** (16 test suites), incluye 10 tests de integración específicos de SPEC 0002 (`devices_endpoint.test.ts`: POST/GET `/api/devices`, 409 duplicado, 400 validación BLE address/name).
- Mobile: `packages/mobile` → mismo patrón de invocación directa → **42/42 tests PASS** (6 test suites): `ble_scanner.test.ts` (13), `device_api.test.ts` (4), `useConnection.test.ts` (6), `DevicesScreen.test.tsx` (7), más `HomeScreen.test.tsx` (5) y `device_store.test.ts` heredados.
- No hay tests E2E (Detox) — la SPEC los listaba en "Tests Requeridos" pero no se implementaron ni se documentó por qué (gap, ver abajo).

### Qué salió mal

- **Repetición exacta del gap ya documentado en SPEC 0001**: `npx jest` desde la raíz del monorepo sigue fallando por resolución del shim `.bin/jest` en Windows/Git Bash (`Cannot find module '...\node_modules\node_modules\jest\bin\jest.js'`), tanto en backend como en mobile. La nota que la retrospectiva de 0001 añadió a CLAUDE.md §4.1 ("cómo verificar tests de forma fiable por package") no incluyó el comando exacto que sí funciona (invocar el binario directamente vía ruta relativa `../../node_modules/.bin/jest.cmd`), así que esta retrospectiva tuvo que re-descubrirlo por tanteo en vez de copiarlo de la documentación. Es fricción de proceso recurrente, no un problema nuevo de esta feature.
- **Desviación silenciosa del plan de archivos de la SPEC sin actualizar la SPEC**: la sección "Archivos Afectados" prometía `DeviceList.tsx` (componente separado) y actualizar `RootNavigator.tsx`. Lo entregado en cambio: la lista de dispositivos está inline dentro de `DevicesScreen.tsx` (no hay `DeviceList.tsx`), y no existe `RootNavigator.tsx` — `App.tsx` sigue renderizando únicamente `HomeScreen`, con un comentario explícito ("Navigation introduced once more than one screen exists") que reconoce la desviación pero nunca se reflejó de vuelta en la SPEC ni en el checklist de RF/CA. **`DevicesScreen` no está montada en la app real**: solo existe verificada por su propio test aislado (React Testing Library), no hay ninguna prueba de que un usuario pueda navegar a ella desde `HomeScreen`. CA6 ("próxima vez que abre app, puede reconectar sin rescannear") se valida solo a nivel de hook (`useConnection.test.ts`), no a nivel de app montada.
- **Servicio no anticipado por la SPEC**: `scan_service.ts` (backend, 41 líneas) no aparece en "Services Involved" ni en "Archivos Afectados" de la SPEC. No es necesariamente un problema (el Arquitecto lo añadió por una razón de diseño válida — separar el escaneo de la persistencia), pero la SPEC no se actualizó para reflejar el diseño real entregado, rompiendo la trazabilidad spec↔código para quien la lea después.
- **Tests E2E (Detox) omitidos sin nota explícita**: la sección "Tests Requeridos" de la SPEC pedía 4 escenarios E2E con Detox. No se implementó ninguno y no hay mención en el SPEC de por qué (¿Detox no está configurado aún en el monorepo? ¿se pospuso a otra SPEC?). Esto deja un CA (conexión exitosa → verde) sin cobertura end-to-end real, solo cubierto por unit/component tests con mocks de BLE.

### Qué se puede mejorar/optimizar

- **Añadir a CLAUDE.md/QUICK_REFERENCE.md el comando exacto de test por-package** que sí funciona en este entorno (Windows + Git Bash + monorepo Yarn), en vez de la nota genérica ya añadida en la retrospectiva de 0001. Comando verificado: `cd packages/<pkg> && ../../node_modules/.bin/jest.cmd --silent`. Esto evita que cada retrospectiva futura vuelva a perder tiempo re-descubriéndolo.
- **Exigir que el Agente Docs sincronice "Archivos Afectados"/"Services Involved" con lo realmente entregado** antes de mover la SPEC a `completed/` — no solo mover el archivo, sino diffear el plan contra el árbol real de `src/` y anotar desviaciones (igual que ya se exige para DEPENDENCY_MATRIX.md en la lección de SPEC 0016 de BetterBus). Aquí no se hizo: `DeviceList.tsx`/`RootNavigator.tsx` siguen apareciendo como "✅" en la SPEC completada aunque nunca se crearon.
- **Patrón reutilizable candidato a skill**: la estructura service+repository+validación-antes-de-persistir en `device_service.ts` (valida BLE address, detecta duplicado case-insensitive antes de INSERT) es un patrón limpio que se repetirá en SPEC 0003 (UDS) y 0005 (Device Management API) — vale la pena extraer a `docs/SKILLS.md` como `validate-before-persist-service`.
- **Cobertura E2E real**: antes de dar por "Completada" una SPEC que promete Detox, decidir explícitamente en la propia SPEC si Detox se pospone (y a qué SPEC) en vez de omitirlo en silencio.

### Precisión de estimación

- Estimado: M (1-2 días persona) / ~120-150 min wall-clock de agentes (según nota del propio SPEC).
- Real (wall-clock de agentes, inferido de la profundidad de la entrega: 131+42=173 tests, 6 servicios/hooks nuevos, 1 endpoint con validación completa): consistente con el rango M/~120-150 min estimado. **Sin desviación significativa** en esta dimensión.
- Sin embargo, el **alcance real difiere del alcance planeado** (navegación y componente de lista no entregados, servicio de scan no planeado) — la duración total coincidió con el estimado, pero repartida sobre un conjunto de entregables distinto al declarado. Esto sugiere que la estimación de tiempo fue razonable, pero el plan de archivos de la SPEC no predijo bien el diseño real.

### Patrones para skill reutilizable

- `validate-before-persist-service`: patrón de servicio que valida forma (regex BLE MAC), reglas de negocio (duplicado case-insensitive) y solo entonces persiste, devolviendo errores 400/409 diferenciados. Ya usado en `device_service.ts`; candidato claro para 0003 y 0005.
- `mocked-ble-adapter-testing`: el patrón de test en `ble_scanner.test.ts` (mock de `BleManager` con emisión controlada de eventos de scan/connect, incluyendo timeout y error de pairing) es reutilizable para cualquier feature futura que dependa de `IDeviceConnector`.

### Acción sobre CLAUDE.md / templates

- ✅ Aplicado: nota en `docs/QUICK_REFERENCE.md` (ver abajo) con el comando de test verificado por-package (`../../node_modules/.bin/jest.cmd --silent`), reemplazando/complementando la nota genérica de la retrospectiva de 0001.
- ⚠️ Señalado para confirmación del usuario (no aplicado automáticamente por ser de alcance ambiguo): añadir al checklist del Agente Docs (CLAUDE.md §4.4, "Agente Docs") un paso de "diff plan-vs-entrega" antes de mover una SPEC a `completed/`, similar al ya existente para BetterBus en su propio CLAUDE.md (lección de SPEC 0016). Esto tocaría la definición de responsabilidades del Agente Docs, que el usuario puede preferir revisar antes de aplicar.
