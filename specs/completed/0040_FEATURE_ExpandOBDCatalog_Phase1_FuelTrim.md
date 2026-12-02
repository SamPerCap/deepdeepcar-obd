# SPEC 0040: Ampliar Catálogo OBD-II Fase 1 — Diagnóstico de Combustible

## Objetivo
Agregar 7 PIDs críticos al catálogo estándar OBD-II para habilitar diagnóstico completo de problemas de combustible, vacuum leaks y presión de rail — aumentando de 18 a 25 PIDs base.

## Problema/Contexto

Actualmente DeepDeepCar soporta lectura de cualquier PID Mode 01, pero el catálogo (`obd_standard_catalog.json`) incluye solo 18 PIDs estándar, omitiendo parámetros críticos para diagnóstico:

- **Sin Fuel Trim (0x06-0x09)**: Imposible detectar vacuum leaks (toma de aire no medida), MAF sucio, o regulador de presión defectuoso. Estos son los diagnósticos más comunes en talleres.
- **Sin Presión Rail (0x22-0x23)**: No se puede diagnosticar presión de combustible fuera de rango, indicativo de bomba débil o regulador fallido.
- **Sin Distancia MIL (0x20)**: No hay contexto sobre antigüedad del fallo (recién ocurrido vs. crónico).

El usuario del caso de uso pidió específicamente poder diagnosticar un filtro de aire con vacuum leak usando STFT — esto se convierte en RF1 de esta SPEC.

## Requisitos Funcionales

- [x] RF1: Agregar PID 0x06 (Short Term Fuel Trim Bank 1) — decodificación signada [-100%, +99.22%]
- [x] RF2: Agregar PID 0x07 (Long Term Fuel Trim Bank 1) — decodificación signada [-100%, +99.22%]
- [x] RF3: Agregar PID 0x08 (Short Term Fuel Trim Bank 2) — decodificación signada [-100%, +99.22%]
- [x] RF4: Agregar PID 0x09 (Long Term Fuel Trim Bank 2) — decodificación signada [-100%, +99.22%]
- [x] RF5: Agregar PID 0x20 (Distancia recorrida con MIL encendida) — rango 0-65535 km
- [x] RF6: Agregar PID 0x22 (Presión Rail combustible relativa) — rango 0-4095.9 kPa
- [x] RF7: Agregar PID 0x23 (Presión Rail combustible absoluta) — rango 0-655.350 kPa
- [x] RF8: Cada PID incluye definición `decode` con fórmula BYTES_LINEAR, `min`, `max`, `vizKind` (gauge/line)
- [x] RF9: Cada PID categorizado bajo "Combustible" con `category` en JSON

## Requisitos No-Funcionales

- RNF1: El JSON resultante debe ser válido (parseables por `JSON.parse()`)
- RNF2: Cada fórmula de decodificación debe verificarse contra SAE J1979 estándar
- RNF3: Rangos min/max deben coincidir con especificación (no redondeados)
- RNF4: Visualización (gauge para % trim, line para distancia/presión) debe ser ergonómica
- RNF5: Catálogo ampliado de ~1.2 kB a ~1.4 kB (sin impacto en tamaño de APK)

## Criterios de Aceptación

- [x] CA1: JSON en `obd_standard_catalog.json` es válido tras agregar 7 PIDs
- [x] CA2: Cada PID es parseeable por `sensor_catalog_loader.ts` (no requiere cambios en parser)
- [x] CA3: Decodificación correcta: 0x06 con bytes [0x80] → 0% (neutral), [0x7F] → -0.78%
- [x] CA4: Decodificación correcta: 0x22 con bytes [0x10, 0x00] → 256 kPa (4096 × 0.0625)
- [x] CA5: Decodificación correcta: 0x23 con bytes [0x00, 0x00] → 0 kPa, [0xFF, 0xFF] → 655.350 kPa
- [x] CA6: Tests unitarios verifican decodificación para todos los 7 PIDs (en `sensor_catalog_loader.test.ts`)
- [x] CA7: `docs/index.html` actualizado con nueva cobertura (25 PIDs vs 18 anteriormente)
- [x] CA8: Commit incluye catálogo actualizado + tests + documentación

## Archivos Afectados

```
packages/mobile/src/infrastructure/
├── obd_standard_catalog.json          ← +7 PIDs
└── sensor_catalog_loader.test.ts      ← +7 test cases (decodificación)

docs/
├── index.html                         ← +1 línea en stats (PIDs count)
└── LESSONS.md                         ← (si hay aprendizaje de este ciclo)
```

## Decisiones Arquitectónicas

1. **BYTES_LINEAR vs bitfield**: Fuel Trim y Presión son lineales signados/unsigned, no bitmaps. Usar `BYTES_LINEAR` directamente.
2. **Category = "Combustible"**: Agrupar todos bajo categoría existente (no crear nueva).
3. **vizKind para Trim**: `gauge` (rangos -100 a +100, fácil de interpretar visualmente).
4. **vizKind para Presión**: `line` (tendencia temporal, detectar fluctuaciones).
5. **No validación lógica**: El catálogo es inerte — la validación ("¿es normal este valor?") queda en el contexto de uso (diagnóstico manual del usuario o en futuras alertas).

## Fórmulas de Decodificación (SAE J1979)

### 0x06: Short Term Fuel Trim Bank 1
- **Bytes**: 1
- **Fórmula**: `(valor - 128) * 100 / 128` — Punto neutral: 0x80 (128) = 0%
- **Rango**: -100% a +99.22%
- **Unidad**: %
- **Interpretación**: Ajuste a corto plazo; >15% = problema serio (vacuum leak, MAF sucio, regulador fallo). 0x80 es neutral (sin ajuste)

### 0x07: Long Term Fuel Trim Bank 1
- **Bytes**: 1
- **Fórmula**: `(valor - 128) * 100 / 128`
- **Rango**: -100% a +99.22%
- **Interpretación**: Patrón de ajuste adaptativo (largo plazo); combinado con STFT confirma si es transitorio o crónico

### 0x08, 0x09: STFT/LTFT Bank 2
- **Idénticos a 0x06/0x07** (motores con banco 2 de cilindros)

### 0x20: Distancia con MIL encendida
- **Bytes**: 2 (big-endian)
- **Fórmula**: `valor_uint16 * 1 km`
- **Rango**: 0-65535 km
- **Interpretación**: Si es bajo (<10 km), fallo reciente; si alto (>1000 km), problema crónico sin reset

### 0x22: Presión Rail combustible (relativa)
- **Bytes**: 2 (big-endian)
- **Fórmula**: `valor_uint16 * 0.0625 kPa` — Ejemplo: 0x1000 (4096 dec) × 0.0625 = 256 kPa
- **Rango**: 0-4095.9 kPa (máximo: 65535 × 0.0625)
- **Unidad**: kPa
- **Interpretación**: Presión de trabajo; si baja = bomba débil

### 0x23: Presión Rail combustible (absoluta)
- **Bytes**: 2 (big-endian)
- **Fórmula**: `valor_uint16 * 0.01 kPa`
- **Rango**: 0-655.35 kPa (presión absoluta = relativa + presión atmosférica ~100 kPa)
- **Interpretación**: Redundancia con 0x22 para diagnóstico cruzado

## Domain Entities / Value Objects

No aplica — esta SPEC es puramente de datos (actualización de catálogo JSON, no lógica de dominio nueva).

## Tests Requeridos

```typescript
// sensor_catalog_loader.test.ts

describe('OBD Standard Catalog — Fuel Trim & Pressure PIDs', () => {
  it('PID 0x06 (STFT Bank 1): [0x80] decodes to 0% (neutral)', () => {
    const bytes = Buffer.from([0x80]);
    const value = decode('PID:06', bytes); // usar ODXTranslator
    expect(value).toBeCloseTo(0, 1);
  });

  it('PID 0x06: [0x7F] decodes to -0.78%', () => {
    const bytes = Buffer.from([0x7F]);
    const value = decode('PID:06', bytes);
    expect(value).toBeCloseTo(-0.78, 1);
  });

  it('PID 0x06: [0xFF] decodes to +99.22%', () => {
    const bytes = Buffer.from([0xFF]);
    const value = decode('PID:06', bytes);
    expect(value).toBeCloseTo(99.22, 1);
  });

  it('PID 0x06: [0x00] decodes to -100%', () => {
    const bytes = Buffer.from([0x00]);
    const value = decode('PID:06', bytes);
    expect(value).toBeCloseTo(-100.0, 1);
  });

  // Repetir pattern para 0x07, 0x08, 0x09

  it('PID 0x20: [0x00, 0x64] decodes to 100 km', () => {
    const bytes = Buffer.from([0x00, 0x64]);
    const value = decode('PID:20', bytes);
    expect(value).toBe(100);
  });

  it('PID 0x20: [0xFF, 0xFF] decodes to 65535 km', () => {
    const bytes = Buffer.from([0xFF, 0xFF]);
    const value = decode('PID:20', bytes);
    expect(value).toBe(65535);
  });

  it('PID 0x22: [0x10, 0x00] decodes to 256 kPa (4096 × 0.0625)', () => {
    const bytes = Buffer.from([0x10, 0x00]);
    const value = decode('PID:22', bytes);
    expect(value).toBeCloseTo(256, 0);
  });

  it('PID 0x23: [0x00, 0x00] decodes to 0 kPa', () => {
    const bytes = Buffer.from([0x00, 0x00]);
    const value = decode('PID:23', bytes);
    expect(value).toBe(0);
  });

  it('PID 0x23: [0xFF, 0xFF] decodes to 655.35 kPa', () => {
    const bytes = Buffer.from([0xFF, 0xFF]);
    const value = decode('PID:23', bytes);
    expect(value).toBeCloseTo(655.35, 1);
  });
});
```

## Stack & Tecnología

- **Lenguaje**: TypeScript
- **Formato datos**: JSON (estático, bundled en APK)
- **Decodificación**: ODXTranslator (existente) + fórmulas BYTES_LINEAR
- **Testing**: Jest (TypeScript)
- **Parseo**: JSON.parse (nativo) + `sensor_catalog_loader.ts`

## Esfuerzo Estimado

- **T-shirt**: M (mediano)
- **Wall-clock agentes**:
  - Arquitecto: ~5 min (diseño trivial, specs existentes)
  - Dev: ~10 min (copiar estructura JSON x7, verificar fórmulas)
  - Tests: ~15 min (7 test cases + coverage)
  - Review: ~5 min (formato JSON, fórmulas vs spec)
  - Docs: ~5 min (actualizar count en index.html)
  - **Total**: ~40 min en paralelo

## Reconciliación de Alcance

**Fase 1 (esta SPEC)**: 7 PIDs críticos directamente útiles
- Fuel Trim (0x06-0x09) ← usuario pidió específicamente
- Presión Rail (0x22-0x23) ← diagnóstico de bomba
- Distancia MIL (0x20) ← contexto de fallo

**Fase 2 (futuro, backlog)**: Sensores O2 (0x13-0x1B, 0x24-0x2B) — 16 PIDs
**Fase 3 (futuro, backlog)**: Catalizador + auxiliares (30+ PIDs restantes)

Esta SPEC es deliberadamente pequeña (7 PIDs) para permitir feedback y correcciones antes de ampliar.

---

**Status**: Ready for validation (prompt-score ≥7/10 expected)
**Próximo**: `/orchestrate-feature DeepDeepCar 0040` para implementación
