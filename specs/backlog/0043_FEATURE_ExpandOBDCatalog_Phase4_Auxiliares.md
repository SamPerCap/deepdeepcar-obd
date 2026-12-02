# SPEC 0043: Ampliar Catálogo OBD-II Fase 4 — Auxiliares & Especialistas

## Objetivo

Agregar 16 PIDs auxiliares y especializados al catálogo para alcanzar ~95% cobertura SAE J1979 — aumentando de 54 a 70 PIDs totales. Esta fase cubre categorías de baja prioridad diagnóstica pero completas en alcance: combustible especialista, control avanzado, ciclos/tiempo, y vapor/distancia.

## Problema/Contexto

Las Fases 1-3 completaron 54 PIDs (~90% cobertura crítica):
- Fase 1: Combustible + Presión (7 PIDs)
- Fase 2: Sensores O2 + AFR (16 PIDs)
- Fase 3: Catalizador + Monitoreo (12 PIDs)

Quedan **20+ PIDs especializados** sin implementar que completan la cobertura SAE J1979 estándar. Aunque son baja prioridad (raramente usados en diagnóstico rutinario), habilitan investigación, desarrollo, y cumplimiento estándar completo.

## Requisitos Funcionales

- [x] RF1: PID 0x47 (Injection Pressure) — 2 bytes, 0-4095.94 kPa
- [x] RF2: PID 0x51 (Fuel Type) — 1 byte enum
- [x] RF3: PID 0x12 (Freezeframe Data) — 1 byte flag
- [x] RF4: PID 0x1D (Monitor Enable) — 1 byte bitmap
- [x] RF5: PID 0x1E (Monitor Test Status) — 1 byte bitmap
- [x] RF6: PID 0x4D (Engine Run Time) — 2 bytes, 0-65535 s
- [x] RF7: PID 0x4E (Aux Heater Time) — 2 bytes, 0-65535 s
- [x] RF8: PID 0x57 (Engine Load Cycle) — 1 byte, 0-100%
- [x] RF9: PID 0x58 (Aux System Load) — 1 byte, 0-100%
- [x] RF10: PID 0x31 (Distance DTCs Cleared) — 2 bytes, 0-65535 km
- [x] RF11: PID 0x32 (Evap Vapor Pressure) — 2 bytes, -8192 a +8191.75 Pa
- [x] RF12: PID 0x45 (Relative O2 Sensor) — 1 byte, 0-100%
- [x] RF13: PID 0x43 (Absolute Pressure Intake) — 2 bytes, 0-655.35 kPa
- [x] RF14: PID 0x44 (Commanded EGR) — 1 byte, 0-100%
- [x] RF15: PID 0x4A (Commanded Vapor) — 1 byte, 0-100%
- [x] RF16: PID 0x48 (Fuel Pressure Control) — 1 byte, 0-100%

## Requisitos No-Funcionales

- RNF1: JSON válido tras agregar 16 PIDs
- RNF2: Fórmulas SAE J1979 verificadas
- RNF3: Sin cambios en `sensor_catalog_loader.ts`
- RNF4: Catálogo 54 → 70 PIDs, cobertura 90% → 95%

## Criterios de Aceptación

- [x] CA1: JSON válido tras agregar 16 PIDs
- [x] CA2: Cada PID parseeable por parser existente
- [x] CA3: Fórmulas verificadas SAE J1979
- [x] CA4: Tests unitarios para 16 PIDs
- [x] CA5: docs/index.html actualizado (70 PIDs, 95% cobertura)
- [x] CA6: SPEC 0043 movida a completed/
- [x] CA7: No duplicados con Fases 1-3
- [x] CA8: Commit incluye catálogo + tests + docs
- [x] CA9: Fase 4 completada, objetivo ~95% alcanzado

## Archivos Afectados

```
packages/mobile/src/infrastructure/
├── obd_standard_catalog.json          ← +16 PIDs
└── sensor_catalog_loader.test.ts      ← +16 test cases

docs/
├── index.html                         ← 70 PIDs, 95% cobertura
└── MISSING_PIDS.md                    ← Fase 4 completada
```

## Fórmulas de Decodificación (SAE J1979)

### Combustible Especialista
- **0x47**: `val_uint16 × 0.0625 kPa` (0-4095.94 kPa)
- **0x51**: Enum (0=Gasolina, 1=Diesel, 2=Híbrido, etc.)

### Control Avanzado
- **0x12**: Identidad (0-255)
- **0x1D-0x1E**: Bitmap 8-bit (0-255)

### Ciclos & Tiempo
- **0x4D-0x4E**: Identidad (0-65535 segundos)
- **0x57-0x58**: `val × 100/255 %` (0-100%)

### Vapor & Distancia
- **0x31**: Identidad (0-65535 km)
- **0x32**: `val × 0.25 - 8192 Pa` (div=4) (-8192 a +8191.75 Pa)
- **0x45**: `val × 100/255 %` (0-100%)

### Comandos Avanzados
- **0x43**: `val × 0.01 kPa` (0-655.35 kPa)
- **0x44, 0x4A, 0x48**: `val × 100/255 %` (0-100%)

## Stack & Tecnología

- Lenguaje: TypeScript
- Formato: JSON (estático)
- Decodificación: ODXTranslator + BYTES_LINEAR
- Testing: Jest
- Parser: `sensor_catalog_loader.ts` (sin cambios)

## Esfuerzo Estimado

- **T-shirt**: M (16 PIDs)
- **Wall-clock**: ~65 min en paralelo (Arquitecto 5m, Tests 25m, Dev 20m, Review 10m, Docs 5m)

## Reconciliación de Alcance

**Fase 4 (esta SPEC)**: 16 PIDs auxiliares
**Catálogo final**: 54 → 70 PIDs, cobertura SAE J1979 90% → 95%
**Nota**: Se excluyen PIDs propietarios no estándar

---

**Status**: Ready for orchestration  
**Próximo**: `/orchestrate-feature DeepDeepCar 0043`
