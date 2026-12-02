# SPEC: BLE Device Discovery & Pairing (Vgate iCar Pro)

## Objective
Implement discovery and pairing of BLE devices (Vgate iCar Pro) in the mobile app, letting the user connect to their OBD device and save it automatically for future connections.

## Problem/Context
Without this feature, the user cannot connect their Vgate iCar Pro device to the app. It is the entry point for all later sensor readings. The user needs to:
1. Discover available BLE devices (scan)
2. Select the Vgate iCar Pro from the list
3. Pair automatically
4. Save the device to reconnect without rescanning

## Functional Requirements

- [ ] FR1: Scan for BLE devices in range (max 30 seconds)
- [ ] FR2: Filter by the name "Vgate iCar" (ignore others)
- [ ] FR3: Show the list of found devices in the UI (name, RSSI)
- [ ] FR4: When a device is selected, connect via BLE
- [ ] FR5: Save the paired device in the DB (Device entity)
- [ ] FR6: Allow reconnecting to saved devices without rescanning
- [ ] FR7: Show connection state (connecting, connected, disconnected)
- [ ] FR8: Handle errors: timeout, device offline, pairing rejection

## Non-Functional Requirements

- Performance: Scan completes in < 30 seconds
- Power: Scanning uses BLE low-energy (does not drain the battery quickly)
- UX: Clean interface, clear states (loading, success, error)
- Compatibility: Works on Android 8.0+
- Scalability: Save multiple devices (favorites list)

## Acceptance Criteria

- [ ] AC1: Scan finds the Vgate iCar Pro device within 30 seconds
- [ ] AC2: The list shows the device name and RSSI
- [ ] AC3: When selected, connects via BLE (timeout 10 seconds)
- [ ] AC4: Successful connection → state "Conectado" (Connected) + green icon
- [ ] AC5: Device is saved in the DB (Device entity created)
- [ ] AC6: The next time the app is opened, it can reconnect without rescanning
- [ ] AC7: Connection error shows a clear message (timeout, rejected, etc.)
- [ ] AC8: Tests: scan, selection, connection, persistence covered

## Architectural Constraints

- **SOLID**: BLE scanning in an injectable service (IDeviceConnector already exists)
- **Clean Arch**: UI (mobile) → Services (application) → Repository (persistence)
- **Do not break**: Do not modify IDeviceConnector (use it for connection, not for scan)
- **DI**: BLE adapter injected, not hardcoded in the component

## Domain Entities & Value Objects

### Entities
- `Device` (existing, update)
  - id (uuid)
  - address (BLE MAC: XX:XX:XX:XX:XX:XX)
  - name (string: "Vgate iCar Pro")
  - type (enum: BLE | Serial | WiFi)
  - isConnected (boolean)
  - lastConnected (timestamp)
  - createdAt (timestamp)

### Value Objects
- `BLEAddress` (existing since SPEC 0001, validate XX:XX:XX:XX:XX:XX)
- `DeviceSignal` (new: RSSI in dBm, e.g. -45)
  - value (number, -100 to 0)
  - strength (enum: Weak, Fair, Good, Excellent)

## Services Involved

### Mobile (React Native)
- `BLEScanner` service → scans for devices
- `DeviceStore` (Zustand) → global connection state
- `useConnection` hook → handles connection/reconnection

### Backend (Express)
- `DeviceRepository` → saveDevice(), getDevices()
- `DeviceService` (application) → orchestrates the DB
- `GET /api/devices` → lists saved devices
- `POST /api/devices/:id/reconnect` → reconnect

## Business Rules

- BR1: Only show devices whose name contains "Vgate" (filter)
- BR2: Maximum 1 active device at a time (disconnect if there is another)
- BR3: Save automatically on successful connection
- BR4: No duplicates allowed (if the MAC already exists, update instead of creating)
- BR5: Connection timeout: 10 seconds (if it does not connect, error)

## Data Flow

```
┌─────────────────────────────────────────────────┐
│ Mobile (React Native)                          │
│ ┌───────────────────────────────────────────┐   │
│ │ DevicesScreen.tsx                         │   │
│ │ ┌─ Button: "Escanear dispositivos"      │   │
│ │ └─ List: [Vgate iCar Pro (-45 dBm)]     │   │
│ └───────────────────────────────────────────┘   │
│            ↓ On select                          │
│ ┌───────────────────────────────────────────┐   │
│ │ BLEScanner.connect(address)                │   │
│ │ ├─ Connect via react-native-ble-plx       │   │
│ │ ├─ Wait 10 seconds                        │   │
│ │ └─ Emit event: "connected"                │   │
│ └───────────────────────────────────────────┘   │
│            ↓ Success                            │
│ ┌───────────────────────────────────────────┐   │
│ │ HTTP POST /api/devices                    │   │
│ │ Body: { address, name, type: "BLE" }    │   │
│ └───────────────────────────────────────────┘   │
│            ↓                                    │
┌─────────────────────────────────────────────────┐
│ Backend (Express + PostgreSQL)                  │
│ ┌───────────────────────────────────────────┐   │
│ │ DeviceRepository.save(device)              │   │
│ │ ├─ Creates Device entity                  │   │
│ │ └─ Persists to the DB                     │   │
│ └───────────────────────────────────────────┘   │
│            ↓                                    │
│ ┌───────────────────────────────────────────┐   │
│ │ GET /api/devices → [{ id, address, ... }]│   │
│ │ (Next time: list to reconnect)           │   │
│ └───────────────────────────────────────────┘   │
└─────────────────────────────────────────────────┘
                    ↓ BLE
              Vgate iCar Pro
              (Bluetooth 4.0)
```

## Affected Files

### Backend
- ✅ `packages/backend/src/api/routes/devices.ts` (update: POST create)
- ✅ `packages/backend/src/application/services/device_service.ts` (new)
- ✅ `packages/backend/src/infrastructure/database/models.ts` (update Device)

### Mobile
- ✅ `packages/mobile/src/screens/DevicesScreen.tsx` (new: scan + list)
- ✅ `packages/mobile/src/services/ble_scanner.ts` (new: react-native-ble-plx)
- ✅ `packages/mobile/src/store/device_store.ts` (update: connection state)
- ✅ `packages/mobile/src/hooks/useConnection.ts` (new: auto-reconnect logic)
- ✅ `packages/mobile/src/components/DeviceList.tsx` (new: list UI)
- ✅ `packages/mobile/src/navigation/RootNavigator.tsx` (update: add DevicesScreen)

### Shared
- ✅ `packages/shared/src/dto.ts` (update: DeviceDTO)

## Required Tests

### Backend Unit Tests
- [ ] DeviceService.createDevice() → Device saved in the DB
- [ ] DeviceService.getDevices() → list ordered by lastConnected
- [ ] Device.isDuplicate() → do not create if the MAC already exists
- [ ] BLEAddress validation → reject invalid MACs

### Backend Integration Tests
- [ ] POST /api/devices → 201, Device created
- [ ] POST /api/devices (duplicate) → 409 Conflict
- [ ] GET /api/devices → 200, array of devices
- [ ] GET /api/devices/:id → 200, specific device

### Mobile Unit Tests
- [ ] BLEScanner.scan() → emits list of devices
- [ ] BLEScanner.connect(address) → connects successfully
- [ ] BLEScanner.connect() timeout → error after 10s
- [ ] DeviceStore → updates global state

### Mobile E2E Tests (Detox)
- [ ] Open DevicesScreen → no errors
- [ ] "Escanear" (Scan) button → starts the scan (show loading)
- [ ] Select device → shows "Conectando..." (Connecting...)
- [ ] Successful connection → state "Conectado" + green

## Estimated Effort
- [X] M (1-2 days)
- [ ] L (3-5 days)

**Expected agent wall-clock**: ~120-150 minutes (parallel)

---

## Technical Notes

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
        return scannedDevice  // Filter by name
      }
    }
  )
  
  // Stop scan after 30 seconds
  setTimeout(() => bleManager.stopDeviceScan(), 30000)
  
  return devices
}

export async function connect(deviceId: string): Promise<void> {
  const device = await bleManager.connectToDevice(deviceId, {
    timeout: 10000  // 10 seconds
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

## Design Decisions

- **react-native-ble-plx**: Mature library, supports BLE 4.0, active community
- **Filter by name**: Avoids showing other BLE devices that are not relevant
- **10s timeout**: Balance between UX (reasonable wait) and fast failure
- **DB in the backend**: Centralized source of truth, allows multi-device in the future
- **Zustand store**: Simple global state, better than Redux for this case

## Retrospective

_(Completed by the Retrospective Agent after implementation — real verification executed, not just code reading)_

### Verification executed

- Backend: `packages/backend` → `../../node_modules/.bin/jest.cmd --silent` (invoked directly, NOT `npx jest` from the root — see tooling gap below) → **131/131 tests PASS** (16 test suites), includes 10 integration tests specific to SPEC 0002 (`devices_endpoint.test.ts`: POST/GET `/api/devices`, 409 duplicate, 400 BLE address/name validation).
- Mobile: `packages/mobile` → same direct-invocation pattern → **42/42 tests PASS** (6 test suites): `ble_scanner.test.ts` (13), `device_api.test.ts` (4), `useConnection.test.ts` (6), `DevicesScreen.test.tsx` (7), plus the inherited `HomeScreen.test.tsx` (5) and `device_store.test.ts`.
- There are no E2E tests (Detox) — the SPEC listed them under "Required Tests" but they were not implemented and no reason was documented (gap, see below).

### What went wrong

- **Exact repetition of the gap already documented in SPEC 0001**: `npx jest` from the monorepo root still fails due to `.bin/jest` shim resolution on Windows/Git Bash (`Cannot find module '...\node_modules\node_modules\jest\bin\jest.js'`), in both backend and mobile. The note that the 0001 retrospective added to CLAUDE.md §4.1 ("how to verify tests reliably per package") did not include the exact command that does work (invoking the binary directly via the relative path `../../node_modules/.bin/jest.cmd`), so this retrospective had to rediscover it by trial and error instead of copying it from the documentation. It is recurring process friction, not a new problem of this feature.
- **Silent deviation from the SPEC's file plan without updating the SPEC**: the "Affected Files" section promised `DeviceList.tsx` (separate component) and updating `RootNavigator.tsx`. What was delivered instead: the device list is inline inside `DevicesScreen.tsx` (there is no `DeviceList.tsx`), and `RootNavigator.tsx` does not exist — `App.tsx` still renders only `HomeScreen`, with an explicit comment ("Navigation introduced once more than one screen exists") that acknowledges the deviation but was never reflected back in the SPEC or in the FR/AC checklist. **`DevicesScreen` is not mounted in the real app**: it exists only verified by its own isolated test (React Testing Library), there is no proof that a user can navigate to it from `HomeScreen`. AC6 ("the next time the app is opened, it can reconnect without rescanning") is validated only at the hook level (`useConnection.test.ts`), not at the mounted-app level.
- **Service not anticipated by the SPEC**: `scan_service.ts` (backend, 41 lines) does not appear in the SPEC's "Services Involved" or "Affected Files". It is not necessarily a problem (the Architect added it for a valid design reason — separating scanning from persistence), but the SPEC was not updated to reflect the real design delivered, breaking spec↔code traceability for whoever reads it later.
- **E2E tests (Detox) omitted without an explicit note**: the SPEC's "Required Tests" section asked for 4 E2E scenarios with Detox. None was implemented and the SPEC does not mention why (is Detox not yet configured in the monorepo? was it postponed to another SPEC?). This leaves an AC (successful connection → green) without real end-to-end coverage, covered only by unit/component tests with BLE mocks.

### What can be improved/optimized

- **Add to CLAUDE.md/QUICK_REFERENCE.md the exact per-package test command** that works in this environment (Windows + Git Bash + Yarn monorepo), instead of the generic note already added in the 0001 retrospective. Verified command: `cd packages/<pkg> && ../../node_modules/.bin/jest.cmd --silent`. This prevents every future retrospective from wasting time rediscovering it.
- **Require the Docs Agent to sync "Affected Files"/"Services Involved" with what was actually delivered** before moving the SPEC to `completed/` — not just moving the file, but diffing the plan against the real `src/` tree and noting deviations (as is already required for DEPENDENCY_MATRIX.md in the lesson from BetterBus SPEC 0016). This was not done here: `DeviceList.tsx`/`RootNavigator.tsx` still appear as "✅" in the completed SPEC even though they were never created.
- **Reusable skill pattern candidate**: the service+repository+validate-before-persist structure in `device_service.ts` (validates BLE address, detects duplicates case-insensitively before INSERT) is a clean pattern that will repeat in SPEC 0003 (UDS) and 0005 (Device Management API) — worth extracting to `docs/SKILLS.md` as `validate-before-persist-service`.
- **Real E2E coverage**: before marking "Completed" a SPEC that promises Detox, decide explicitly in the SPEC itself whether Detox is postponed (and to which SPEC) instead of silently omitting it.

### Estimation accuracy

- Estimated: M (1-2 person-days) / ~120-150 min agent wall-clock (per the SPEC's own note).
- Actual (agent wall-clock, inferred from the depth of the delivery: 131+42=173 tests, 6 new services/hooks, 1 endpoint with full validation): consistent with the estimated M/~120-150 min range. **No significant deviation** on this dimension.
- However, the **actual scope differs from the planned scope** (navigation and list component not delivered, scan service not planned) — the total duration matched the estimate, but spread over a different set of deliverables than declared. This suggests the time estimate was reasonable, but the SPEC's file plan did not predict the real design well.

### Patterns for a reusable skill

- `validate-before-persist-service`: service pattern that validates shape (BLE MAC regex), business rules (case-insensitive duplicate) and only then persists, returning differentiated 400/409 errors. Already used in `device_service.ts`; clear candidate for 0003 and 0005.
- `mocked-ble-adapter-testing`: the test pattern in `ble_scanner.test.ts` (mock of `BleManager` with controlled emission of scan/connect events, including timeout and pairing error) is reusable for any future feature that depends on `IDeviceConnector`.

### Action on CLAUDE.md / templates

- ✅ Applied: note in `docs/QUICK_REFERENCE.md` (see below) with the verified per-package test command (`../../node_modules/.bin/jest.cmd --silent`), replacing/complementing the generic note from the 0001 retrospective.
- ⚠️ Flagged for user confirmation (not applied automatically because its scope is ambiguous): add to the Docs Agent checklist (CLAUDE.md §4.4, "Docs Agent") a "plan-vs-delivery diff" step before moving a SPEC to `completed/`, similar to the one that already exists for BetterBus in its own CLAUDE.md (lesson from SPEC 0016). This would touch the definition of the Docs Agent's responsibilities, which the user may prefer to review before applying.
