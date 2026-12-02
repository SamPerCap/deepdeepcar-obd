# Rules of Business — OBD II & Sensor Conversion

Critical business rules that constrain the development of Coche.

---

## Protocols & Standards

### UDS — Unified Diagnostic Services (ISO 14229)

- **Standard**: ISO 14229-1:2020 (Application Layer)
- **Used in**: Volkswagen Group (VAG), Mercedes, BMW, Audi, Seat, Skoda vehicles
- **DIDs**: Data Identifiers (e.g. IDE00193 = Refrigerant Pressure)
- **Sessions**: Extended Diagnostic Session (0x10 0x03) to read real-time data
- **Timeout**: Typically 2-5 seconds per read

### CAN Bus — Controller Area Network (ISO 11898-1)

- **Speed**: 500 kbaud (OBD II standard)
- **Format**: ID (11-bit) + DLC (0-8 bytes) + Data
- **On the Seat Ibiza MQB A0**: the main ECU (Engine, HVAC, ABS) multiplexes on the physical CAN

---

## Sensor Readings & ODX Conversion (SPEC 0004)

### BR1: Normal HVAC Pressure

- **DID**: IDE00193 (Refrigerant Pressure)
- **Normal range**: 5-16 bar (alarm < 2 or > 25 bar)
- **Formula**: `pressure = byte × 0.5` (LINEAR)
- **Example**: 0x18 (24 decimal) × 0.5 = 12.0 bar ✓
- **Precision**: 0.1 bar (IEEE 754 safe rounding)

### BR2: Valid Current (A/C Compressor)

- **DID**: IDE00201 (N280 Compressor Current)
- **Normal range**: 0-300 mA
- **Formula**: `current = byte × 1` (LINEAR, 1:1 scale)
- **Example**: 0x32 (50 decimal) = 50 mA
- **Precision**: 1 mA

### BR3: ON/OFF State (Boolean)

- **DID**: IDE00202 (A/C Compressor Activation Status)
- **Representation**: 1 (ON) | 0 (OFF)
- **Formula**: `state = (byte >> bitPosition) & 1` (BITFIELD, bit 0)
- **Example**: 0x01 → bit 0 = 1 → compressor ON
- **Unit**: 'boolean' (but internally 1|0 for uniformity)

### BR4: Special ECU Values (Descoped)

- **Values**: 0xFF or 0x00 may indicate an ECU error
- **Decision**: Postponed to the Roadmap (future "plausibility flags" feature)
- **Reason**: Depends on DID-specific analysis and ECU feedback

### BR5: Minimum Precision (0.1 units)

- **Goal**: Avoid floating-point artifacts in the UI (e.g. 12.0000001)
- **Implementation**: `Math.round(value * 10) / 10` (IEEE 754 safe)
- **Not used**: `toFixed()` (returns a string) nor simple truncation (loses precision)

---

## OBD II General Rules

### Service 0x22 — Read Data By Identifier

```
Request:  [0x22] [DID_high] [DID_low]
Response: [0x62] [DID_high] [DID_low] [data...]
Example:  IDE00193 → [0x62] [0x00] [0x93] [0x18]
```

### Service 0x19 — Read DTC By Status

```
Request:  [0x19] [status_mask]
Response: [0x59] [dtc1_high] [dtc1_mid] [dtc1_low] [status1] ...
```

---

## Database & Storage

### Device Entity
- **Fields**: id (UUID), name, address (MAC), type (BLE|Serial|WiFi), lastConnected (timestamp)
- **Rule**: One active device at a time (BR2 — disconnect if there is another)
- **Persistence**: PostgreSQL backend + SQLite mobile

### Sensor Entity
- **Fields**: id, did (IDE00193), name, unit, normalRange
- **Relationship**: 1:N with SensorReading
- **Audit**: Each reading records timestamp, source (UDS vs CAN)

### SensorReading Entity
- **Fields**: id, sensorId (FK), value, unit, timestamp, source, isOutOfRange
- **Retention**: Typically 24-48 hours (sliding window)
- **Analysis**: History to detect trends (e.g. decreasing pressure → leak)

---

## Performance Targets

| Metric | Target | Criticality |
|---------|--------|-----------|
| UDS Single Read | <500ms | High (responsive UI) |
| Batch Read (5 DIDs) | <2s | High |
| ODX Translation | <10ms | Medium (not a typical bottleneck) |
| API Response | <100ms | Medium (99th percentile) |
| BLE Connection | <10s | High (user patience) |

---

## Error Handling

### Critical Severities

1. **Connection Lost**: Reconnect automatically (max 5 attempts)
2. **DID Not Found**: Return 404, do not silence
3. **Out Of Range**: Log + alert UI, but not fatal
4. **Invalid Sensor Data**: Return 400 Bad Request

### Exception Classes (SPEC 0004)

```typescript
// Error hierarchy
ParseError (base)
  ├─ InvalidSensorDataError (empty buffer, invalid format)
  └─ ODXError (specific formula)
      ├─ FormulaNotFoundError (DID does not exist)
      └─ InvalidFormulaConfigError (Zod schema fail)
```

---

## Compliance & Auditing

- **Traceability**: Every reading with timestamp, source, user (mobile)
- **Logs**: Structured JSON with context (deviceId, did, value, error)
- **Retention**: GDPR compliance (optional anonymization after 90 days)
- **Verifiability**: Recovery tests for historical data

---

## Future Roadmap (Not Implemented Yet)

- **HVAC Predictive**: Pressure vs time curves → preventive alert
- **ODX Real Files**: Load from Bosch-format files (XML)
- **DB-Backed Catalogs**: DIDs without code changes (admin UI)
- **Multi-Vehicle**: Simultaneous support for multiple vehicles
- **Cloud Sync**: Optional telemetry to a remote backend

---

## References

- ISO 14229-1:2020 — UDS Standard
- ISO 11898-1 — CAN Bus Physical Layer
- VAG Group — Repair Manuals (confidential)
- SPEC 0004 — [Sensor Data Parser ODX Translation](../specs/completed/0004_FEATURE_SensorDataParser_ODXTranslation.md)

---

**Last Updated**: 2026-07-03 (SPEC 0004 completed)  
**Maintained by**: Docs Agent
