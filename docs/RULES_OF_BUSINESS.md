# Rules of Business — OBD II & Sensor Conversion

Reglas críticas de negocio que coaccionan el desarrollo de Coche.

---

## Protocolos & Estándares

### UDS — Unified Diagnostic Services (ISO 14229)

- **Standard**: ISO 14229-1:2020 (Application Layer)
- **Usado en**: Vehículos Volkswagen Group (VAG), Mercedes, BMW, Audi, Seat, Skoda
- **DIDs**: Data Identifiers (ej: IDE00193 = Presión Refrigerante)
- **Sesiones**: Extended Diagnostic Session (0x10 0x03) para leer datos en tiempo real
- **Timeout**: Típicamente 2-5 segundos por lectura

### CAN Bus — Controller Area Network (ISO 11898-1)

- **Velocidad**: 500 kbaud (OBD II estándar)
- **Formato**: ID (11-bit) + DLC (0-8 bytes) + Data
- **En Seat Ibiza MQB A0**: ECU principal (Engine, HVAC, ABS) multiplexa en CAN físico

---

## Sensor Readings & ODX Conversion (SPEC 0004)

### BR1: Presión Normal HVAC

- **DID**: IDE00193 (Refrigerant Pressure)
- **Rango normal**: 5-16 bar (alarma < 2 o > 25 bar)
- **Fórmula**: `presión = byte × 0.5` (LINEAR)
- **Ejemplo**: 0x18 (24 decimal) × 0.5 = 12.0 bar ✓
- **Precisión**: 0.1 bar (IEEE 754 safe rounding)

### BR2: Corriente Válida (Compresor A/C)

- **DID**: IDE00201 (N280 Compressor Current)
- **Rango normal**: 0-300 mA
- **Fórmula**: `corriente = byte × 1` (LINEAR, escala 1:1)
- **Ejemplo**: 0x32 (50 decimal) = 50 mA
- **Precisión**: 1 mA

### BR3: Estado ON/OFF (Booleano)

- **DID**: IDE00202 (A/C Compressor Activation Status)
- **Representación**: 1 (ON) | 0 (OFF)
- **Fórmula**: `estado = (byte >> bitPosition) & 1` (BITFIELD, bit 0)
- **Ejemplo**: 0x01 → bit 0 = 1 → compressor ON
- **Unidad**: 'boolean' (pero internamente 1|0 para uniformidad)

### BR4: Valores Especiales ECU (Descopado)

- **Valores**: 0xFF o 0x00 pueden indicar error ECU
- **Decisión**: Pospuesto al Roadmap (Feature futura "plausibility flags")
- **Razón**: Depende de análisis DID específico y feedback ECU

### BR5: Precisión Mínima (0.1 unidades)

- **Objetivo**: Evitar artefactos de punto flotante en UI (ej: 12.0000001)
- **Implementación**: `Math.round(value * 10) / 10` (IEEE 754 safe)
- **No se usa**: `toFixed()` (retorna string) ni truncación simple (pierde precisión)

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
- **Campos**: id (UUID), name, address (MAC), type (BLE|Serial|WiFi), lastConnected (timestamp)
- **Regla**: Un device activo a la vez (BR2 — desconectar si hay otro)
- **Persistencia**: PostgreSQL backend + SQLite mobile

### Sensor Entity
- **Campos**: id, did (IDE00193), name, unit, normalRange
- **Relación**: 1:N con SensorReading
- **Auditoría**: Cada lectura registra timestamp, source (UDS vs CAN)

### SensorReading Entity
- **Campos**: id, sensorId (FK), value, unit, timestamp, source, isOutOfRange
- **Retención**: Típicamente 24-48 horas (sliding window)
- **Análisis**: Histórico para detectar tendencias (ej: presión decreciente → fuga)

---

## Performance Targets

| Métrica | Target | Criticidad |
|---------|--------|-----------|
| UDS Single Read | <500ms | Alta (UI responsiva) |
| Batch Read (5 DIDs) | <2s | Alta |
| ODX Translation | <10ms | Media (no es bottleneck típico) |
| API Response | <100ms | Media (99th percentile) |
| BLE Connection | <10s | Alta (user patience) |

---

## Error Handling

### Gravedades Críticas

1. **Connection Lost**: Reconectar automáticamente (max 5 intentos)
2. **DID Not Found**: Retornar 404, no silenciar
3. **Out Of Range**: Log + alert UI, pero no fatal
4. **Invalid Sensor Data**: Retornar 400 Bad Request

### Clases de Excepción (SPEC 0004)

```typescript
// Jerarquía de errores
ParseError (base)
  ├─ InvalidSensorDataError (buffer vacío, formato inválido)
  └─ ODXError (fórmula específica)
      ├─ FormulaNotFoundError (DID no existe)
      └─ InvalidFormulaConfigError (schema Zod fail)
```

---

## Compliance & Auditing

- **Traceabilidad**: Cada lectura con timestamp, source, user (móvil)
- **Logs**: JSON estructurado con contexto (deviceId, did, value, error)
- **Retención**: Conformidad con GDPR (anonimización tras 90 días opcional)
- **Verificabilidad**: Pruebas de recuperación de datos históricos

---

## Future Roadmap (Not Implemented Yet)

- **HVAC Predictive**: Curvas de presión vs tiempo → alerta preventiva
- **ODX Real Files**: Cargar desde archivos Bosch format (XML)
- **DB-Backed Catalogs**: DIDs sin code change (admin UI)
- **Multi-Vehicle**: Soporte simultáneo de múltiples vehículos
- **Cloud Sync**: Telemetría opcional a backend remoto

---

## References

- ISO 14229-1:2020 — UDS Standard
- ISO 11898-1 — CAN Bus Physical Layer
- VAG Group — Repair Manuals (confidential)
- SPEC 0004 — [Sensor Data Parser ODX Translation](../specs/completed/0004_FEATURE_SensorDataParser_ODXTranslation.md)

---

**Last Updated**: 2026-07-03 (SPEC 0004 completada)  
**Maintained by**: Agente Docs
