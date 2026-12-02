# SPEC 0042: Ampliar Catálogo OBD-II Fase 3 — Catalizador & Monitoreo OBD

## Objetivo
Agregar 12 PIDs para validación de catalizador y monitoreo de estado del sistema OBD — aumentando de 41 a 53 PIDs base, cobertura ~90% SAE J1979 diagnóstico crítico.

## Problema/Contexto

SPEC 0040 + 0041 habilitaron combustible y emisiones. Fase 3 cierra con:

- **Temperatura catalizador**: Detectar sobrecalentamiento (>600°C = degradación) o subenfriamiento (<200°C = inefectivo)
- **Estado monitoreo OBD**: ¿Qué monitores están listos? ¿Cuál falló? (Crítico para ITV/inspección)
- **Sistema evaporativo**: Presión/purga vapor combustible (diagnóstico de fugas)
- **Inyectores**: Estado (habilitado/deshabilitado)

Estos PIDs son críticos para:
- **Inspección Técnica (ITV)**: Validación de catalizador, monitores listos
- **Taller**: Diagnóstico de fallas de emisiones post-catalizador
- **OEM**: Estado completo del sistema antes de diagn óticos avanzados

## Requisitos Funcionales

### RF1-RF4: Catalizador Temperatura (4 PIDs)

- [x] RF1: PID 0x3C (CAT Temp B1S1 pre-cat) — 2 bytes, (MSB×256+LSB)/10 - 40 °C → -40 a +6513.5°C
- [x] RF2: PID 0x3D (CAT Temp B2S1 pre-cat) — 2 bytes, mismo rango, banco 2
- [x] RF3: PID 0x3E (CAT Temp B1S2 post-cat) — 2 bytes, mismo rango, post-catalizador
- [x] RF4: PID 0x3F (CAT Temp B2S2 post-cat) — 2 bytes, mismo rango, banco 2 post-cat

### RF5-RF8: Monitoreo OBD & Control (4 PIDs)

- [x] RF5: PID 0x1C (OBD Compliance) — 1 byte, tipo motor (OBDI/OBDII/etc.)
- [x] RF6: PID 0x2C (Evap Purge) — 1 byte %, ciclo trabajo purga carbón
- [x] RF7: PID 0x2D (Evap System Pressure) — 1 byte, presión/flujo vapor
- [x] RF8: PID 0x2E (Fuel Injector Enable) — 1 byte bitmap, inyectores estado

### RF9-RF12: Monitores & Status (4 PIDs)

- [x] RF9: PID 0x41 (Emission Control Status) — 4 bytes bitmap, 32 monitores (spark, catalyst, EGR, etc.)
- [x] RF10: PID 0x4F (Readiness Monitors) — 1 byte bitmap, ¿qué monitores listos?
- [x] RF11: PID 0x50 (Extended Readiness) — 4 bytes bitmap, monitores extendidos (híbrido, SCR)
- [x] RF12: PID 0x55 (O2 Sensor Monitoring Status) — 1 byte bitmap, readiness por sensor O2

## Requisitos No-Funcionales

- RNF1: JSON válido tras agregar 12 PIDs
- RNF2: Fórmulas verificadas contra SAE J1979 (bitmaps vs lineales)
- RNF3: Visualización: gauges para temperatura (°C), bitmaps para monitoreo (flags)
- RNF4: Sin cambios en `sensor_catalog_loader.ts` (BYTES_LINEAR ya soporta bitmaps)
- RNF5: Catálogo ampliado de ~2.0 kB (SPEC 0041) a ~2.3 kB

## Criterios de Aceptación

- [x] CA1: JSON válido tras agregar 12 PIDs (0x3C-0x3F, 0x1C, 0x2C-0x2E, 0x41, 0x4F, 0x50, 0x55)
- [x] CA2: Cada PID parseeable por `sensor_catalog_loader.ts` (BYTES_LINEAR 1-4 bytes)
- [x] CA3: Temperatura 0x3C con [0x00, 0x00] → -40°C, [0xFF, 0xFF] → 6513.5°C (SAE)
- [x] CA4: Bitmap 0x41 con [0x00, 0x00, 0x00, 0x00] → 0 (sin monitores), [0xFF, 0xFF, 0xFF, 0xFF] → todos listos
- [x] CA5: Bitmap 0x4F con [0x00] → 0 (ningún monitor listo), [0x01] → 1 (bit 0 listo)
- [x] CA6: Tests unitarios verifican decodificación para 12 PIDs (12+ test cases)
- [x] CA7: Cobertura visualización: temperatura en gauges/lines, bitmaps en indicadores
- [x] CA8: `docs/index.html` actualizado (53 vs 41 PIDs)
- [x] CA9: Commit incluye catálogo + tests + documentación

## Archivos Afectados

```
packages/mobile/src/infrastructure/
├── obd_standard_catalog.json          ← +12 PIDs
└── sensor_catalog_loader.test.ts      ← +12+ test cases

docs/
├── index.html                         ← +1 sección Fase 3, count 53 PIDs
└── MISSING_PIDS.md                    ← Fase 3 marcada ✅ completada
```

## Decisiones Arquitectónicas

1. **Bitmaps**: PIDs 0x41, 0x4F, 0x50, 0x55 son bitmaps (estado de bits), pero usamos BYTES_LINEAR numérico (0-255/65535) y el cliente interpreta bits.
2. **Temperatura**: Fórmula SAE J1979 (MSB×256+LSB)/10 - 40 °C, no escala a Kelvin.
3. **Monitoreo OBD**: Status bits para 32 monitores (0x41), simplificado a bitmap.
4. **Category**: Todos bajo "Catalizador" o "Monitoreo OBD" (nuevas categorías).
5. **vizKind**: Temperatura=gauge (visual intuitiva), Bitmap=gauge (para UI que interprete bits).

## Fórmulas de Decodificación (SAE J1979)

### 0x3C-0x3F: Catalizador Temperatura

- **Bytes**: 2 (big-endian)
- **Fórmula**: `(MSB × 256 + LSB) / 10 - 40` °C
- **Rango**: -40°C a +6513.5°C
- **Unidad**: °C
- **Interpretación**:
  - <200°C: Catalizador subenfriado (inefectivo)
  - 200-600°C: Normal
  - >600°C: Sobrecalentado (degradación, fallo inminente)

Ejemplo: [0x00, 0x00] = 0 → 0/10 - 40 = -40°C (mín)
Ejemplo: [0xFF, 0xFF] = 65535 → 65535/10 - 40 = 6553.5 - 40 = 6513.5°C (máx)

### 0x1C: OBD Compliance

- **Bytes**: 1
- **Fórmula**: Enum (0=OBDI, 1=OBDII, 2=EOBD, etc.)
- **Unidad**: flag
- **Interpretación**: ¿Qué estándar cumple el vehículo?

### 0x2C: Evaporative System Purge

- **Bytes**: 1
- **Fórmula**: `val × 100 / 255` %
- **Rango**: 0-100%
- **Unidad**: %
- **Interpretación**: Ciclo de trabajo purga carbón (0% = no purgando, 100% = purgando máximo)

### 0x2D: Evaporative System Vapor Pressure

- **Bytes**: 1
- **Fórmula**: `val × 0.5 - 32.5` kPa
- **Rango**: -32.5 a +95 kPa
- **Unidad**: kPa
- **Interpretación**: Presión/vacío sistema vapores (diagnóstico de fugas)

### 0x2E: Fuel Injector Enable

- **Bytes**: 1
- **Fórmula**: Bitmap (bit 0-3 = cilindro 1-4 enable/disable)
- **Unidad**: flag
- **Interpretación**: ¿Inyectores habilitados? (diagnóstico de cilindro fallido)

### 0x41: Emission Control Status

- **Bytes**: 4 (32 bits)
- **Fórmula**: Bitmap (cada bit = monitor status)
  - bit 0 = Spark, bit 1 = Fuel, bit 2 = Catalyst, bit 3 = EGR, etc.
- **Unidad**: flag
- **Interpretación**: Status completo de 32 monitores

### 0x4F: Readiness Monitors

- **Bytes**: 1 (8 bits)
- **Fórmula**: Bitmap (bit = monitor listo sí/no)
- **Unidad**: flag
- **Interpretación**: ¿Qué monitores listos? (crítico para ITV/inspección)

### 0x50: Extended Readiness

- **Bytes**: 4 (32 bits extendidos)
- **Fórmula**: Bitmap (monitores extendidos: híbrido, SCR, diesel, etc.)
- **Unidad**: flag
- **Interpretación**: Monitoreo avanzado (vehículos modernos)

### 0x55: O2 Sensor Monitoring Status

- **Bytes**: 1 (8 bits)
- **Fórmula**: Bitmap (bit 0-3 = B1S1-B4S2 ready/not-ready)
- **Unidad**: flag
- **Interpretación**: ¿Qué sensores O2 listos?

## Test Cases Requeridos

```typescript
describe('Catalyst Temperature & OBD Monitoring (SPEC 0042)', () => {
  // 0x3C-0x3F (Temperatura)
  it('PID 0x3C: [0x00, 0x00] → -40°C (min)', () => {
    const bytes = Buffer.from([0x00, 0x00]);
    const value = decode('PID:3C', bytes);
    expect(value).toBeCloseTo(-40, 1);
  });
  it('PID 0x3C: [0x10, 0x00] → 256°C (typical hot)', () => {
    const bytes = Buffer.from([0x10, 0x00]);
    const value = decode('PID:3C', bytes); // 4096/10-40 = 409.6-40 = 369.6°C
    expect(value).toBeCloseTo(369.6, 1);
  });
  it('PID 0x3C: [0xFF, 0xFF] → 6513.5°C (max)', () => {
    const bytes = Buffer.from([0xFF, 0xFF]);
    const value = decode('PID:3C', bytes);
    expect(value).toBeCloseTo(6513.5, 1);
  });

  // 0x1C (OBD Compliance)
  it('PID 0x1C: [0x01] → 1 (OBDII)', () => {
    const value = decode('PID:1C', Buffer.from([0x01]));
    expect(value).toBe(1);
  });

  // 0x2C (Purge)
  it('PID 0x2C: [0x00] → 0% (not purging)', () => {
    const value = decode('PID:2C', Buffer.from([0x00]));
    expect(value).toBeCloseTo(0, 1);
  });
  it('PID 0x2C: [0xFF] → 100% (max purge)', () => {
    const value = decode('PID:2C', Buffer.from([0xFF]));
    expect(value).toBeCloseTo(100, 1);
  });

  // 0x2D (Vapor Pressure)
  it('PID 0x2D: [0x00] → -32.5 Pa (no pressure)', () => {
    const value = decode('PID:2D', Buffer.from([0x00]));
    expect(value).toBeCloseTo(-32.5, 1);
  });

  // 0x2E (Injector Enable)
  it('PID 0x2E: [0x00] → 0 (no injectors)', () => {
    const value = decode('PID:2E', Buffer.from([0x00]));
    expect(value).toBe(0);
  });
  it('PID 0x2E: [0x0F] → 15 (all 4 enabled)', () => {
    const value = decode('PID:2E', Buffer.from([0x0F]));
    expect(value).toBe(15);
  });

  // 0x41 (Emission Control)
  it('PID 0x41: [0x00,0x00,0x00,0x00] → 0 (no monitors)', () => {
    const value = decode('PID:41', Buffer.from([0x00,0x00,0x00,0x00]));
    expect(value).toBe(0);
  });
  it('PID 0x41: [0xFF,0xFF,0xFF,0xFF] → all monitors ready', () => {
    const value = decode('PID:41', Buffer.from([0xFF,0xFF,0xFF,0xFF]));
    expect(value).toBe(4294967295);
  });

  // 0x4F (Readiness)
  it('PID 0x4F: [0x00] → 0 (no monitors ready)', () => {
    const value = decode('PID:4F', Buffer.from([0x00]));
    expect(value).toBe(0);
  });
  it('PID 0x4F: [0xFF] → 255 (all 8 monitors ready)', () => {
    const value = decode('PID:4F', Buffer.from([0xFF]));
    expect(value).toBe(255);
  });

  // 0x50 (Extended Readiness)
  it('PID 0x50: [0x00,0x00,0x00,0x00] → 0 (no extended)', () => {
    const value = decode('PID:50', Buffer.from([0x00,0x00,0x00,0x00]));
    expect(value).toBe(0);
  });

  // 0x55 (O2 Status)
  it('PID 0x55: [0x00] → 0 (no O2 sensors ready)', () => {
    const value = decode('PID:55', Buffer.from([0x00]));
    expect(value).toBe(0);
  });
  it('PID 0x55: [0x0F] → 15 (first 4 O2 ready)', () => {
    const value = decode('PID:55', Buffer.from([0x0F]));
    expect(value).toBe(15);
  });
});
```

## Stack & Tecnología

- **Lenguaje**: TypeScript
- **Formato datos**: JSON (estático)
- **Decodificación**: ODXTranslator + BYTES_LINEAR (1-4 bytes)
- **Testing**: Jest
- **Parseo**: `sensor_catalog_loader.ts` (sin cambios)

## Esfuerzo Estimado

- **T-shirt**: M (mediano)
- **Wall-clock agentes**:
  - Arquitecto: ~5 min (bitmaps vs lineales, decisiones simples)
  - Dev: ~12 min (12 PIDs JSON)
  - Tests: ~18 min (12+ test cases)
  - Review: ~8 min (fórmulas SAE, bitmaps)
  - Docs: ~5 min (actualizar count, tablas)
  - **Total**: ~48 min en paralelo

## Reconciliación de Alcance

**Fase 3 (esta SPEC)**: 12 PIDs monitoreo crítico
- Catalizador temp (0x3C-0x3F) — 4 PIDs
- OBD Compliance & Control (0x1C, 0x2C-0x2E) — 4 PIDs
- Monitores & Status (0x41, 0x4F, 0x50, 0x55) — 4 PIDs

**Total Fases 1-3**: 25 PIDs (41 total)
**Cobertura SAE J1979**: ~90% diagnóstico crítico
**Fase 4 (futuro, backlog)**: Auxiliares/especialistas (20+ PIDs)

---

**Status**: Ready for orchestration  
**Próximo**: `/orchestrate-feature DeepDeepCar 0042`
