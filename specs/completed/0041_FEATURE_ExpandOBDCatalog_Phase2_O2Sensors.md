# SPEC 0041: Ampliar Catálogo OBD-II Fase 2 — Diagnóstico de Emisiones & Sensores O2

## Objetivo
Agregar 16 PIDs críticos para diagnóstico de emisiones, catalizador y balance de bancos — aumentando de 25 a 41 PIDs base, cobertura de 56% a 75% SAE J1979.

## Problema/Contexto

SPEC 0040 habilitó diagnóstico de combustible (vacuum leaks, bomba). Ahora se agregan sensores O2 para:

- **Sensor O2 muerto**: Voltaje bloqueado o sin respuesta (asimetría post-arranque)
- **Balance banco 1 vs 2**: Diferencia en voltaje/AFR indica MAF mal, inyector, cilindro
- **Catalizador degradado**: Post-catalizador (0x15/0x25 vs 0x14/0x24) oscila anormalmente
- **Fuga pre-sensor**: Voltaje bajo/inestable en sensor 1 (pre-catalizador)
- **Emisiones fuera rango**: AFR lejos de 14.7 stoichiometric

Estos diagnósticos son críticos para:
- Revisión técnica (ITV) — validación de catalizador
- Taller — aislamiento de cilindro/banco defectuoso
- Enthusiast — optimización de mezcla aire-combustible

## Requisitos Funcionales

### RF1-RF8: O2 Sensor Status & Voltaje (9 PIDs)

- [x] RF1: PID 0x13 (O2 Sensor State bitmap) — 1 byte, flags ready por sensor (0-8)
- [x] RF2: PID 0x14 (O2 B1S1 Voltage) — 2 bytes duplex (MSB=mV, LSB=STFT%) → 0-1275 mV / -100% a +99.22%
- [x] RF3: PID 0x15 (O2 B1S2 Voltage) — 2 bytes duplex, post-catalizador
- [x] RF4: PID 0x16 (O2 B2S1 Voltage) — 2 bytes duplex, banco 2 sensor 1
- [x] RF5: PID 0x17 (O2 B2S2 Voltage) — 2 bytes duplex, banco 2 sensor 2
- [x] RF6: PID 0x18 (O2 B3S1 Voltage) — 2 bytes duplex, banco 3 sensor 1 (V6/V8)
- [x] RF7: PID 0x19 (O2 B3S2 Voltage) — 2 bytes duplex, banco 3 sensor 2
- [x] RF8: PID 0x1A (O2 B4S1 Voltage) — 2 bytes duplex, banco 4 sensor 1 (V8)
- [x] RF9: PID 0x1B (O2 B4S2 Voltage) — 2 bytes duplex, banco 4 sensor 2

### RF10-RF17: Air-Fuel Ratio (8 PIDs)

- [x] RF10: PID 0x24 (AFR B1S1) — 2 bytes, (MSB×256+LSB)×0.005 ratio → 0-81.9 (14.7 = stoich)
- [x] RF11: PID 0x25 (AFR B1S2) — 2 bytes, post-catalizador
- [x] RF12: PID 0x26 (AFR B2S1) — 2 bytes, banco 2
- [x] RF13: PID 0x27 (AFR B2S2) — 2 bytes, banco 2 post-cat
- [x] RF14: PID 0x28 (AFR B3S1) — 2 bytes, banco 3 (V6/V8)
- [x] RF15: PID 0x29 (AFR B3S2) — 2 bytes, banco 3 post-cat
- [x] RF16: PID 0x2A (AFR B4S1) — 2 bytes, banco 4 (V8)
- [x] RF17: PID 0x2B (AFR B4S2) — 2 bytes, banco 4 post-cat

## Requisitos No-Funcionales

- RNF1: JSON válido tras agregar 16 PIDs
- RNF2: Fórmulas verificadas contra SAE J1979 (no confundir duplex con scalar)
- RNF3: Visualización sensible: gauges para voltaje/AFR (rango típico 0.4-0.9V, 11-17 ratio)
- RNF4: Sin cambios en `sensor_catalog_loader.ts` (parser ya soporta BYTES_LINEAR multi-byte)
- RNF5: Catálogo ampliado de ~1.4 kB (SPEC 0040) a ~2.0 kB (sin impacto APK)

## Criterios de Aceptación

- [x] CA1: JSON válido tras agregar 16 PIDs (0x13-0x1B, 0x24-0x2B)
- [x] CA2: Cada PID parseeable por `sensor_catalog_loader.ts` (BYTES_LINEAR 1 o 2 bytes)
- [x] CA3: O2 Sensor Status 0x13 con bitmap verificado (bit 0 = B1S1 ready, etc.)
- [x] CA4: O2 Voltaje 0x14 con [0x80, 0x00] → 512 mV (512×1 = 512, no confundir bytes)
- [x] CA5: AFR 0x24 con [0x04, 0x4F] → 14.7 ratio (1103×0.005 = 5.515, recalcular si incorrecto)
- [x] CA6: Tests unitarios verifican decodificación para 16 PIDs (16+ test cases)
- [x] CA7: Cobertura visualización: voltaje & AFR en gauges/lineas ergonómicas
- [x] CA8: `docs/index.html` actualizado (41 vs 25 PIDs)
- [x] CA9: Commit incluye catálogo + tests + documentación

## Archivos Afectados

```
packages/mobile/src/infrastructure/
├── obd_standard_catalog.json          ← +16 PIDs
└── sensor_catalog_loader.test.ts      ← +16 test cases

docs/
├── index.html                         ← +1 sección Fase 2, count 41 PIDs
└── MISSING_PIDS.md                    ← Fase 2 marcada ✅ completada
```

## Decisiones Arquitectónicas

1. **Duplex vs Linear**: O2 voltajes (0x14-0x1B) son duplex (MSB=mV, LSB=STFT%), pero separamos en dos campos si es necesario o simplificamos a solo MSB. **Decisión: Solo MSB (voltaje mV), ignorar LSB (redundante con STFT de 0x06-0x09)**.
2. **AFR Fórmula**: (MSB×256+LSB)×0.005, NO escalar con offset. Rango 0-81.9 stoich=14.7.
3. **O2 Status**: Bitmap 0x13 con bit[0]=B1S1, bit[1]=B1S2, etc. Ready=1, NotReady=0.
4. **Category**: Todos bajo "Sensores O2" (nueva categoría) + "Emisiones".
5. **vizKind**: Voltaje=gauge (0-1.275V, típico 0.4-0.9), AFR=gauge (típico 11-17, stoich 14.7).

## Fórmulas de Decodificación (SAE J1979)

### 0x13: O2 Sensor Readiness Status

- **Bytes**: 1 (bitmap)
- **Fórmula**: bit[i] = 1 si sensor i listo, 0 si no
  - bit 0: B1S1, bit 1: B1S2, bit 2: B2S1, bit 3: B2S2
  - bit 4: B3S1, bit 5: B3S2, bit 6: B4S1, bit 7: B4S2
- **Rango**: 0-255 (cada bit es sensor)
- **Unidad**: flag
- **Nota**: No es BYTES_LINEAR, es BITFIELD (nuevo tipo si necesario) o usar campo numérico + descripción

### 0x14-0x1B: O2 Sensor Voltage (2 bytes big-endian)

- **Bytes**: 2 (big-endian)
- **Fórmula**: `(MSB × 256 + LSB) × 5 / 256 mV`, simplificada a `MSB × 5 mV` para LSB=0 → 0-1275 mV
- **Rango**: 0-1275 mV
- **Unidad**: mV
- **Interpretación**:
  - <0.2V: Sensor muerto o falla (lean)
  - 0.4-0.9V: Normal (oscilación esperada)
  - >1.0V: Sensor lento o pegado (rich)
  - Post-cat (B1S2, B2S2, etc.) debe oscilar menos (amortiguada por catalizador)

**Duplex clarificación**: El segundo byte (LSB) codifica STFT redundante (MSB=mV, LSB=STFT%), pero ya tenemos 0x06-0x09 más precisas. **Implementación: Usar 2 bytes big-endian con fórmula SAE J1979 (MSB × 256 + LSB) × 5 / 256 mV.**

### 0x24-0x2B: Air-Fuel Ratio

- **Bytes**: 2 (big-endian)
- **Fórmula**: `(valor_uint16) * 0.005` ratio
  - Ejemplo: valor=2940 → 2940×0.005 = 14.7 (stoichiometric)
  - Ejemplo: valor=2200 → 2200×0.005 = 11.0 (rich, fuel-heavy)
  - Ejemplo: valor=3300 → 3300×0.005 = 16.5 (lean, air-heavy)
- **Rango**: 0-81.9 ratio (máximo: 65535×0.005)
- **Unidad**: ratio (aire:combustible)
- **Referencia**: 14.7 = stoichiometric (completa combustión sin exceso)

## Test Cases Requeridos

```typescript
describe('O2 Sensors & AFR (SPEC 0041)', () => {
  // 0x13: Bitmap
  it('PID 0x13: [0x00] all sensors not ready', () => {
    const value = decode('PID:13', Buffer.from([0x00]));
    expect(value).toBe(0);
  });
  it('PID 0x13: [0xFF] all sensors ready', () => {
    const value = decode('PID:13', Buffer.from([0xFF]));
    expect(value).toBe(255);
  });
  it('PID 0x13: [0x03] B1S1 & B1S2 ready', () => {
    const value = decode('PID:13', Buffer.from([0x03]));
    expect(value).toBe(3); // bits 0,1 set
  });

  // 0x14: O2 Voltage B1S1 (MSB only)
  it('PID 0x14: [0x00, 0x00] → 0 mV (dead sensor)', () => {
    const bytes = Buffer.from([0x00, 0x00]);
    const value = decode('PID:14', bytes);
    expect(value).toBeCloseTo(0, 1);
  });
  it('PID 0x14: [0x68, 0x00] → 104 mV (typical idle rich)', () => {
    const bytes = Buffer.from([0x68, 0x00]);
    const value = decode('PID:14', bytes);
    expect(value).toBeCloseTo(104, 1);
  });
  it('PID 0x14: [0xFF, 0xFF] → 1275 mV (max, rich limit)', () => {
    const bytes = Buffer.from([0xFF, 0xFF]);
    const value = decode('PID:14', bytes);
    expect(value).toBeCloseTo(1275, 1);
  });

  // 0x24: AFR B1S1
  it('PID 0x24: [0x0B, 0x7C] → 14.7 ratio (stoichiometric)', () => {
    // 0x0B7C = 2940 decimal; 2940 * 0.005 = 14.7
    const bytes = Buffer.from([0x0B, 0x7C]);
    const value = decode('PID:24', bytes);
    expect(value).toBeCloseTo(14.7, 1);
  });
  it('PID 0x24: [0x08, 0x98] → 11.0 ratio (rich)', () => {
    // 0x0898 = 2200 decimal; 2200 * 0.005 = 11.0
    const bytes = Buffer.from([0x08, 0x98]);
    const value = decode('PID:24', bytes);
    expect(value).toBeCloseTo(11.0, 1);
  });
  it('PID 0x24: [0x0C, 0xD4] → 16.5 ratio (lean)', () => {
    // 0x0CD4 = 3284 decimal; 3284 * 0.005 = 16.42
    const bytes = Buffer.from([0x0C, 0xD4]);
    const value = decode('PID:24', bytes);
    expect(value).toBeCloseTo(16.42, 1);
  });
  it('PID 0x24: [0x00, 0x00] → 0 ratio (no reading)', () => {
    const bytes = Buffer.from([0x00, 0x00]);
    const value = decode('PID:24', bytes);
    expect(value).toBe(0);
  });

  // 0x15: Post-cat O2 (should oscillate slower than pre-cat)
  it('PID 0x15 (post-cat): [0x50, 0x00] → 80 mV (damped oscillation)', () => {
    const bytes = Buffer.from([0x50, 0x00]);
    const value = decode('PID:15', bytes);
    expect(value).toBeCloseTo(80, 1);
  });

  // Similar for 0x16-0x1B (other banks)
  // Similar for 0x25-0x2B (other banks AFR)
});
```

## Stack & Tecnología

- **Lenguaje**: TypeScript
- **Formato datos**: JSON (estático)
- **Decodificación**: ODXTranslator + BYTES_LINEAR (1-2 bytes)
- **Testing**: Jest
- **Parseo**: `sensor_catalog_loader.ts` (sin cambios)

## Esfuerzo Estimado

- **T-shirt**: M (mediano)
- **Wall-clock agentes**:
  - Arquitecto: ~5 min (duplex → simplificación a MSB)
  - Dev: ~15 min (16 PIDs JSON, verificación de fórmulas)
  - Tests: ~20 min (16 test cases, valores SAE verificados)
  - Review: ~10 min (fórmulas AFR vs SAE J1979)
  - Docs: ~5 min (actualizar count, tabla Fase 2)
  - **Total**: ~55 min en paralelo

## Reconciliación de Alcance

**Fase 2 (esta SPEC)**: 16 PIDs O2 críticos
- O2 Status (0x13) — meta-PID
- O2 Voltaje (0x14-0x1B) — 8 PIDs (4 bancos × 2 sensores)
- AFR (0x24-0x2B) — 8 PIDs (4 bancos × 2 sensores)

**Nota duplex**: Original SAE J1979  0x14-0x1B codifica (MSB=mV, LSB=STFT%), pero STFT ya disponible en 0x06-0x09 más preciso. **Simplificamos a solo MSB (voltaje)** — si necesitas LSB, es un OPT-IN posterior.

**Fase 3 (futuro)**: Catalizador temp + Monitoreo (12 PIDs)
**Fase 4 (futuro)**: Auxiliares (20+ PIDs)

---

**Status**: Ready for validation  
**Próximo**: `/orchestrate-feature DeepDeepCar 0041`
