# Coche — API Reference

## Endpoints Overview

| Method | Path | Status | SPEC | Description |
|--------|------|--------|------|-------------|
| POST | `/api/devices` | ✅ | 0002 | Create/pair device |
| GET | `/api/devices` | ✅ | 0002 | List paired Bluetooth devices |
| POST | `/api/devices/reconnect` | ✅ | 0002 | Reconnect to device (by address) |
| GET | `/api/devices/:id` | ✅ | 0005 | Get device details by id |
| PUT | `/api/devices/:id` | ✅ | 0005 | Update device (name, isFavorite) |
| DELETE | `/api/devices/:id` | ✅ | 0005 | Delete device |
| POST | `/api/devices/:id/reconnect` | ✅ | 0005 | Reconnect to device (by id) |
| GET | `/api/sensors/:id/readings` | ✅ | 0003 | Read sensor value via UDS |
| GET | `/api/diagnostics/:deviceId/faults` | 🔜 | — | List fault codes (DTCs) |

---

## 1. Read Sensor Value

**GET** `/api/sensors/:id/readings`

Read a single sensor value from the vehicle via UDS protocol. **Consumed by**: DashboardScreen (SPEC 0006) for real-time polling (500ms interval).

### Parameters

- **Path**: `id` (string) — DID (Diagnostic Identifier), e.g., `IDE00193` (HVAC pressure)

### Success Response (200 OK)

```json
{
  "did": "IDE00193",
  "value": 12.0,
  "unit": "bar",
  "withinRange": true,
  "range": [5, 16]
}
```

**Fields**:
- `did` (string) — Requested DID
- `value` (number) — Sensor reading (e.g., 12.0 bar for pressure)
- `unit` (string) — Physical unit (e.g., "bar", "°C", "mA")
- `withinRange` (boolean) — True if value is within the sensor's safe range
- `range` ([number, number]) — Min/max valid values for this sensor

### Error Responses

| Status | Error | Cause | Example |
|--------|-------|-------|---------|
| **400** | `InvalidDiagnosticIdentifierError` | DID format invalid (not IDE%05d) | `GET /api/sensors/BADID/readings` |
| **404** | `UnknownDidError` | DID valid but no byte mapping in codec | `GET /api/sensors/IDE99999/readings` |
| **409** | `SessionNotOpenError` | UDS session failed to open | Internal error (rare) |
| **502** | `UDSNegativeResponseError` | Vehicle/ECU rejected command (7F response) | NRC 0x31 = Request Out Of Range |
| **502** | `UnexpectedResponseError` | Malformed response from ECU | Protocol mismatch |
| **503** | `ConnectionError` | BLE not connected or unavailable | Vgate iCar Pro is stub (expected) |
| **504** | `TimeoutError` | Command timeout (1000ms) after 2 retries | Communication delay |

### Data Flow

1. Client → `GET /api/sensors/IDE00193/readings`
2. `SensorReadingService.readSensor('IDE00193')`
3. `UDSHandler.openSession('extended')` → Send `10 03`, expect `50 03` (with retry on timeout)
4. `UDSHandler.readDataByIdentifier('IDE00193')` → Send `22 00 93`, expect `62 00 93 <data>`
5. `ODXTranslator.parse('IDE00193', [0x18])` → Parse bytes to value (e.g., 12.0 bar)
6. `UDSHandler.closeSession()` → Send `10 01`, expect `50 01`
7. HTTP 200 with SensorReadingDTO

### Implementation Notes

- **Timeout**: Each UDS command has a 1000ms timeout. If exceeded, automatically retries (max 2 attempts total). After 2 timeouts, returns HTTP 504.
- **Session Management**: `SensorReadingService` opens/closes a UDS session per request (atomic). Session is closed in a `finally` block, even if an error occurs (BR3 compliance).
- **DID Codec**: DIDs are mapped to 2-byte UDS identifiers via `MapDidCodec` (injectable). Default mappings:
  - `IDE00193` → `[0x00, 0x93]` (HVAC pressure)
  - `IDE00201` → `[0x00, 0x01]` (Current)
  - Add new mappings by registering in `defaultDidMap()` in `infrastructure/did_codec.ts`

### Supported DIDs (Coche Phase 1)

| DID | Name | Unit | Range | Encoding | Compliance |
|-----|------|------|-------|----------|-----------|
| `IDE00193` | HVAC Pressure | bar | 5–16 | LINEAR (scale 0.5, offset 0) | ISO 14229 |
| `IDE00201` | Motor Current | mA | 0–500 | LINEAR (scale 1.0, offset 0) | ISO 14229 |

(More DIDs added in SPEC 0005+)

---

## 2. Device Management CRUD (SPEC 0005)

### GET /api/devices/:id

Retrieve a single device by id.

**Parameters**
- **Path**: `id` (string) — Device UUID

**Success Response (200 OK)**
```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "address": "XX:XX:XX:XX:XX:XX",
  "name": "Vgate iCar Pro",
  "isFavorite": false,
  "lastConnected": "2026-07-04T10:30:00Z"
}
```

**Error Responses**
| Status | Error | Cause |
|--------|-------|-------|
| **404** | `DeviceNotFoundError` | Device with given id does not exist |

---

### PUT /api/devices/:id

Update device name and/or isFavorite status.

**Parameters**
- **Path**: `id` (string) — Device UUID
- **Body**: 
```json
{
  "name": "My Device",      // optional
  "isFavorite": true        // optional
}
```

**Success Response (200 OK)**
```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "address": "XX:XX:XX:XX:XX:XX",
  "name": "My Device",
  "isFavorite": true,
  "lastConnected": "2026-07-04T10:30:00Z"
}
```

**Error Responses**
| Status | Error | Cause |
|--------|-------|-------|
| **400** | `InvalidDevicePayloadError` | name is empty string or isFavorite is not boolean |
| **404** | `DeviceNotFoundError` | Device with given id does not exist |

---

### DELETE /api/devices/:id

Delete a device by id.

**Parameters**
- **Path**: `id` (string) — Device UUID

**Success Response (204 No Content)**
```
(empty body)
```

**Error Responses**
| Status | Error | Cause |
|--------|-------|-------|
| **404** | `DeviceNotFoundError` | Device with given id does not exist |

---

### POST /api/devices/:id/reconnect

Reconnect to a device (by id) — updates `lastConnected` timestamp and status to 'connected'.

**Parameters**
- **Path**: `id` (string) — Device UUID

**Success Response (200 OK)**
```json
{
  "id": "550e8400-e29b-41d4-a716-446655440000",
  "address": "XX:XX:XX:XX:XX:XX",
  "name": "Vgate iCar Pro",
  "isFavorite": false,
  "lastConnected": "2026-07-04T10:35:00Z"
}
```

**Error Responses**
| Status | Error | Cause |
|--------|-------|-------|
| **404** | `DeviceNotFoundError` | Device with given id does not exist |

---

## Error Handling Middleware

All errors are caught by the centralized error handler (`api/middleware/error_handler.ts`), which maps `error.statusCode` to HTTP response:

```typescript
// Example: UDSNegativeResponseError with statusCode 502
{
  "error": "Request Out Of Range",
  "code": "UDSNegativeResponseError",
  "details": { "errorCode": 0x31, "requestedServiceId": 0x22 }
}
```

---

## Testing Endpoints

### Unit Tests
```bash
cd packages/backend
npm test -- tests/unit/sensor_reading_service.test.ts
```

### Integration Tests
```bash
cd packages/backend
npm test -- tests/integration/sensors_route.test.ts
```

### Manual (with supertest)
```bash
npm test -- --testNamePattern="GET /api/sensors"
```

---

## Status Codes Summary

- **200**: Sensor read successfully
- **400**: Client error (invalid DID format)
- **404**: DID not found in codec registry
- **409**: UDS session conflict (internal state error)
- **502**: Upstream error (ECU negative response or unexpected response)
- **503**: Service unavailable (BLE connection stub; expected until real transport lands)
- **504**: Timeout (upstream did not respond within 1000ms)

---

## Local Persistence (SPEC 0007)

**SPEC 0007** implements on-device **local SQLite persistence** for sensor readings (mobile only).
- **Endpoint coverage**: NONE — 0007 is local storage, not a backend API feature. It reads from `GET /api/sensors/:id/readings` (0003) and persists locally on mobile.
- **Sync to backend**: SPEC 0007 includes RF4 as DEFERRED — requires a new backend endpoint for ingestion that doesn't exist yet (future SPEC).
- **Components**: `expo-sqlite` wrapper (`db/schema.ts`, `services/storage.ts`), retention policy (`lib/reading_retention.ts`), dashboard integration (`useSensorHistory` hook, `DashboardScreen` seed/persist).
- **Offline capability**: YES — historical readings load from local SQLite on app startup, enabling offline analytics.

---

## Future Enhancements (SPEC 0008+)

- Backend ingestion endpoint for mobile-to-cloud sync (SPEC 0007 RF4)
- Support for batch sensor reads (POST `/api/sensors/batch`)
- Caching layer for frequently-read sensors
- Real-time WebSocket stream for continuous sensor monitoring
- ODX file upload to extend DID catalog dynamically
