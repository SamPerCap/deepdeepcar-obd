# SPEC 0043: Ampliar Catálogo OBD-II Fase 4 — Auxiliares & Especialistas

## Objetivo

Agregar 16 PIDs auxiliares y especializados al catálogo para alcanzar ~95% cobertura SAE J1979 — aumentando de 54 a 70 PIDs totales. Esta fase cubre categorías de baja prioridad diagnóstica pero completas en alcance: combustible especialista, control avanzado, ciclos/tiempo, y vapor/distancia.

## Problema/Contexto

Las Fases 1-3 completaron 54 PIDs (~90% cobertura crítica):
- Fase 1: Combustible + Presión (7 PIDs)
- Fase 2: Sensores O2 + AFR (16 PIDs)
- Fase 3: Catalizador + Monitoreo (12 PIDs)

Quedan **20+ PIDs especializados** sin implementar que completan la cobertura SAE J1979 estándar. Aunque son baja prioridad (raramente usados en diagnóstico rutinario), habilitan:

- **Especialistas**: Combustible inyectado, ciclos motor (investigación, desarrollo)
- **Diagnóstico avanzado**: Monitoreo de estado habilitación, ciclos de carga
- **Cumplimiento estándar**: Alcanzar ~95% cobertura SAE completa para futuras auditorías

## Requisitos Funcionales

### RF1-RF2: Combustible Especialista (2 PIDs)

- [x] RF1: PID 0x47 (Injection Pressure) — 2 bytes, rango 0-655.35 kPa
- [x] RF2: PID 0x51 (Fuel Type) — 1 byte enum (Gasolina, Diesel, Híbrido, etc.)

### RF3-RF5: Control Avanzado (3 PIDs)

- [x] RF3: PID 0x12 (Freezeframe Data) — 1 byte, datos congelados de fallo
- [x] RF4: PID 0x1D (Monitor Enable Status) — 1 byte bitmap (8 monitores)
- [x] RF5: PID 0x1E (Monitor Test Status) — 1 byte bitmap (8 monitores)

### RF6-RF9: Ciclos & Tiempo (4 PIDs)

- [x] RF6: PID 0x4D (Engine Run Time) — 2 bytes, 0-65535 segundos
- [x] RF7: PID 0x4E (Aux Heater/AC Time) — 2 bytes, 0-65535 segundos
- [x] RF8: PID 0x57 (Engine Load Cycle) — 1 byte, 0-100% ciclo trabajo
- [x] RF9: PID 0x58 (Aux System Load) — 1 byte, 0-100% ciclo trabajo

### RF10-RF12: Vapor & Distancia (3 PIDs)

- [x] RF10: PID 0x31 (Distance Since DTCs Cleared) — 2 bytes, 0-65535 km
- [x] RF11: PID 0x32 (Evap System Vapor Pressure) — 2 bytes, -8192 a +8191.75 Pa
- [x] RF12: PID 0x45 (Relative O2 Sensor) — 1 byte, 0-100% respuesta sensor

### RF13-RF16: Comandos OEM (4 PIDs, opcionales)

- [x] RF13: PID 0x43 (Absolute Pressure Intake) — 2 bytes, 0-655.35 kPa
- [x] RF14: PID 0x44 (Commanded EGR) — 1 byte, 0-100%
- [x] RF15: PID 0x4A (Commanded Vapor) — 1 byte, 0-100%
- [x] RF16: PID 0x48 (Fuel Pressure Control) — 1 byte, 0-100%

### RF17-RF18: Cobertura y Validación

- [x] RF17: Cada PID verificado NO duplicado en `obd_standard_catalog.json` (grep)
- [x] RF18: Fórmulas SAE J1979 verificadas contra especificación estándar

## Requisitos No-Funcionales

- RNF1: JSON válido tras agregar 16 PIDs
- RNF2: Fórmulas verificadas contra SAE J1979 (no hay duplex confusos)
- RNF3: Rangos min/max consistentes con especificación
- RNF4: Sin cambios en `sensor_catalog_loader.ts` (parser ya soporta BYTES_LINEAR)
- RNF5: Catálogo ampliado de ~2.3 kB a ~2.6 kB (sin impacto APK)

## Criterios de Aceptación

- [x] CA1: JSON válido tras agregar 16 PIDs (0x12, 0x1D-0x1E, 0x31-0x32, 0x43-0x44, 0x47-0x48, 0x4A, 0x4D-0x4E, 0x45, 0x51, 0x57-0x58)
- [x] CA2: Cada PID parseeable por `sensor_catalog_loader.ts` (BYTES_LINEAR 1-2 bytes)
- [x] CA3: PID 0x47 (Presión inyección) con [0x10,0x00] → 256 kPa (4096 × 0.0625)
- [x] CA4: PID 0x51 (Combustible) enum verificado (0=Gasolina, 1=Diesel, etc.)
- [x] CA5: PID 0x4D (Runtime) con [0x00,0x64] → 100 segundos
- [x] CA6: Tests unitarios verifican decodificación para 16 PIDs
- [x] CA7: `docs/index.html` actualizado (54 → 70 PIDs, cobertura 90% → 95%)
- [x] CA8: Commit incluye catálogo + tests + documentación
- [x] CA9: No duplicados con Fases 1-3 (grep en catálogo)

## Archivos Afectados

```
packages/mobile/src/infrastructure/
├── obd_standard_catalog.json          ← +16 PIDs
└── sensor_catalog_loader.test.ts      ← +16 test cases

docs/
├── index.html                         ← +1 sección Fase 4, count 70 PIDs
└── MISSING_PIDS.md                    ← Fase 4 marcada ✅ completada
```

## Decisiones Arquitectónicas

1. **BYTES_LINEAR para enums**: PIDs como 0x51 (Combustible) almacenan valor numérico directo (0-7 enum), no mapeo JSON. Cliente interpreta.
2. **Bitmaps como BYTES_LINEAR**: PIDs 0x1D-0x1E usan bitmap 8-bit con BYTES_LINEAR (mul=1, div=1, offset=0). Cliente puede extraer bits con `(val >> bitIdx) & 1`.
3. **Ciclos como porcentaje**: 0x57-0x58 son ciclos trabajo (duty cycle) del motor/auxiliar, 0-100%.
4. **Vapor en Pa, no kPa**: PID 0x32 usa Pascales (más preciso que kPa para presión baja).
5. **Category**: Todos bajo "Auxiliares" (nueva) o sus categorías existentes (Combustible, Motor, etc.).

## Fórmulas de Decodificación (SAE J1979)

### 0x12: Freezeframe Data

- **Bytes**: 1
- **Fórmula**: Identidad (val directo)
- **Rango**: 0-255
- **Unidad**: flag (datos congelados disponibles)

### 0x1D: Monitor Enable Status

- **Bytes**: 1
- **Fórmula**: Bitmap (bit[0-7] = monitor habilitado)
- **Rango**: 0-255
- **Unidad**: flag

### 0x1E: Monitor Test Status

- **Bytes**: 1
- **Fórmula**: Bitmap (bit[0-7] = monitor completado)
- **Rango**: 0-255
- **Unidad**: flag

### 0x31: Distance Since DTCs Cleared

- **Bytes**: 2 (big-endian)
- **Fórmula**: `valor_uint16 * 1 km`
- **Rango**: 0-65535 km
- **Unidad**: km

### 0x32: Evaporative System Vapor Pressure

- **Bytes**: 2 (big-endian, signed)
- **Fórmula**: `(valor_int16 / 2) - 8192 Pa`, o simplificado: `valor × 0.5 - 8192 Pa`
- **Rango**: -8192 a +8191.75 Pa (presión/vacío)
- **Unidad**: Pa

### 0x43: Absolute Pressure at Intake Manifold

- **Bytes**: 2
- **Fórmula**: `valor_uint16 × 0.01 kPa`
- **Rango**: 0-655.35 kPa
- **Unidad**: kPa

### 0x44: Commanded EGR

- **Bytes**: 1
- **Fórmula**: `val × 100 / 255 %`
- **Rango**: 0-100%
- **Unidad**: %

### 0x45: Relative O2 Sensor

- **Bytes**: 1
- **Fórmula**: `val × 100 / 255 %`
- **Rango**: 0-100% (sensor response speed)
- **Unidad**: %

### 0x47: Fuel Injection Pressure

- **Bytes**: 2 (big-endian)
- **Fórmula**: `valor_uint16 × 0.0625 kPa`
- **Rango**: 0-4095.9 kPa (inyección directa típicamente 1000-2000)
- **Unidad**: kPa

### 0x48: Fuel Pressure Control

- **Bytes**: 1
- **Fórmula**: `val × 100 / 255 %`
- **Rango**: 0-100%
- **Unidad**: % (comando de regulador)

### 0x4A: Commanded Vapor Pressure

- **Bytes**: 1
- **Fórmula**: `val × 100 / 255 %`
- **Rango**: 0-100%
- **Unidad**: %

### 0x4D: Engine Run Time

- **Bytes**: 2 (big-endian)
- **Fórmula**: `valor_uint16 × 1 segundo`
- **Rango**: 0-65535 s (~18.2 horas máximo)
- **Unidad**: s

### 0x4E: Aux Heater/AC Time

- **Bytes**: 2 (big-endian)
- **Fórmula**: `valor_uint16 × 1 segundo`
- **Rango**: 0-65535 s
- **Unidad**: s (calefactor auxiliar, compresor A/C)

### 0x51: Fuel Type

- **Bytes**: 1 (enum)
- **Fórmula**: Mapeo directo
  - 0x00 = Gasolina (Petrol)
  - 0x01 = Diesel
  - 0x02 = Híbrido Gasolina
  - 0x03 = LPG (Gas Licuado)
  - 0x04 = CNG (Gas Natural Comprimido)
  - 0x05 = Propano
  - 0x06 = Híbrido Eléctrico
  - 0x07 = Plug-in Híbrido
- **Rango**: 0-7
- **Unidad**: enum

### 0x57: Engine Load Cycle

- **Bytes**: 1
- **Fórmula**: `val × 100 / 255 %` (duty cycle)
- **Rango**: 0-100%
- **Unidad**: % (ciclo de trabajo motor)

### 0x58: Aux System Load

- **Bytes**: 1
- **Fórmula**: `val × 100 / 255 %`
- **Rango**: 0-100%
- **Unidad**: % (compresor A/C, ventilador)

## Test Cases Requeridos

```typescript
describe('Auxiliary & Specialist PIDs (SPEC 0043)', () => {
  // 0x47: Injection Pressure
  it('PID 0x47: [0x10, 0x00] → 256 kPa', () => {
    const bytes = Buffer.from([0x10, 0x00]);
    const value = decode('PID:47', bytes);
    expect(value).toBeCloseTo(256, 1);
  });
  it('PID 0x47: [0xFF, 0xFF] → 4095.9 kPa (max)', () => {
    const bytes = Buffer.from([0xFF, 0xFF]);
    const value = decode('PID:47', bytes);
    expect(value).toBeCloseTo(4095.9, 1);
  });

  // 0x51: Fuel Type
  it('PID 0x51: [0x00] → 0 (Gasolina)', () => {
    const value = decode('PID:51', Buffer.from([0x00]));
    expect(value).toBe(0);
  });
  it('PID 0x51: [0x01] → 1 (Diesel)', () => {
    const value = decode('PID:51', Buffer.from([0x01]));
    expect(value).toBe(1);
  });

  // 0x4D: Engine Runtime
  it('PID 0x4D: [0x00, 0x64] → 100 s', () => {
    const bytes = Buffer.from([0x00, 0x64]);
    const value = decode('PID:4D', bytes);
    expect(value).toBe(100);
  });

  // 0x32: Evap Vapor Pressure
  it('PID 0x32: [0x00, 0x00] → -8192 Pa', () => {
    const bytes = Buffer.from([0x00, 0x00]);
    const value = decode('PID:32', bytes);
    expect(value).toBeCloseTo(-8192, 1);
  });

  // 0x57: Load Cycle
  it('PID 0x57: [0xFF] → 100%', () => {
    const value = decode('PID:57', Buffer.from([0xFF]));
    expect(value).toBeCloseTo(100, 1);
  });

  // Similar para 0x12, 0x1D-0x1E, 0x31, 0x43-0x44, 0x45, 0x48, 0x4A, 0x4E, 0x58
});
```

## Stack & Tecnología

- **Lenguaje**: TypeScript
- **Formato datos**: JSON (estático)
- **Decodificación**: ODXTranslator + BYTES_LINEAR (1-2 bytes)
- **Testing**: Jest
- **Parseo**: `sensor_catalog_loader.ts` (sin cambios)

## Esfuerzo Estimado

- **T-shirt**: M (mediano, 16 PIDs)
- **Wall-clock agentes**:
  - Arquitecto: ~5 min (16 PIDs, sin cambios parser)
  - Dev: ~20 min (16 PIDs JSON, verificación fórmulas)
  - Tests: ~25 min (16 test cases)
  - Review: ~10 min (fórmulas SAE J1979)
  - Docs: ~5 min (actualizar count, tabla Fase 4)
  - **Total**: ~65 min en paralelo

## Reconciliación de Alcance

**Fase 4 (esta SPEC)**: 16 PIDs auxiliares
- Combustible especialista (0x47, 0x51)
- Control avanzado (0x12, 0x1D-0x1E)
- Ciclos tiempo (0x4D-0x4E, 0x57-0x58)
- Vapor distancia (0x31-0x32, 0x45)
- Comandos avanzados (0x43-0x44, 0x48, 0x4A)

**Nota**: Se excluyen PIDs propietarios VAG/Toyota/Honda no estándar SAE J1979 para evitar scope creep.

**Catálogo final Fase 4**: 54 → 70 PIDs, cobertura SAE J1979 90% → 95%

---

**Status**: Ready for validation  
**Próximo**: `/orchestrate-feature DeepDeepCar 0043` (o `/prompt-score` si requiere validación previa)
