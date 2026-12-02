# SPEC: Sensor Data Parser — ODX Formula Translation

## Objetivo
Implementar parser que convierte bytes crudos del bus CAN (obtenidos vía UDS en SPEC 0003) en valores legibles (presión en bar, corriente en mA, temperatura en °C) utilizando fórmulas ODX para el Seat Ibiza MQB A0.

## Problema/Contexto
UDS retorna bytes puros (ej: `[0x18]`), pero el usuario ve "18" en pantalla, no "12.0 bar". Los vehículos VAG usan archivos ODX que contienen fórmulas de conversión (ej: `presión = byte × 0.5`). Sin este parser:
- Datos crudos sin significado
- Imposible comparar con especificaciones (rango normal: 5-16 bar)
- No entender si hay falla (presión baja, alta, o normal)

Este es el puente entre datos técnicos (UDS/CAN) y diagnóstico funcional.

## Requisitos Funcionales

- [x] RF1: Traducir IDE00193 (bytes → presión en bar)
- [x] RF2: Traducir IDE00201 (bytes → corriente en mA)
- [x] RF3: Traducir IDE00202 (bytes → estado ON/OFF booleano)
- [x] RF4: Soportar múltiples tipos de fórmula (linear, lookup table, bits)
- [x] RF5: Validar rango: si valor fuera de spec, marcar como "Out of Range"
- [x] RF6: Retornar objeto estructurado: { value, unit, range, isInRange }
- [x] RF7: Manejar errores: bytes inválidos, fórmula no encontrada
- [x] RF8: Escalable: agregar nuevos DIDs sin recompilar

## Requisitos No-Funcionales

- Performance: Traducción < 10ms por sensor
- Precisión: Exactitud ±0.1 unidades (bar, mA, etc.)
- Escalabilidad: Soportar 100+ fórmulas ODX
- Mantenibilidad: Fórmulas en JSON/BD, no hardcodeadas

## Criterios de Aceptación

- [x] CA1: translate('IDE00193', Buffer([0x18])) → { value: 12.0, unit: 'bar' } (vía parse() ISensorParser)
- [x] CA2: translate('IDE00201', Buffer([0x32])) → { value: 50, unit: 'mA' }
- [x] CA3: translate('IDE00202', Buffer([0x01])) → { value: 1, unit: 'boolean' } (0|1, no true)
- [x] CA4: Sensor fuera de rango (presión 1.0 bar) → { ..., isInRange: false } (isWithinRange())
- [x] CA5: DID no existente → throw FormulaNotFoundError (extends ODXError)
- [x] CA6: Byte inválido (buffer vacío) → throw InvalidSensorDataError (extends ParseError)
- [x] CA7: Multiplicidad de fórmulas probadas (LINEAR, BITFIELD, estrategias compile-time safe)
- [x] CA8: Tests cubren: éxito, error, rango, tipos (191 backend tests, 100% statements/90% branch nuevos)

## Restricciones Arquitectónicas

- **SOLID**: ISensorParser interface (Core) + ODXTranslator implementación (Infrastructure)
- **Clean Arch**: Services inyectan ISensorParser
- **Escalabilidad**: Fórmulas en JSON config o DB, no switch/if gigante
- **DDD**: SensorValue VO valida rango, not ParseResult

## Domain Entities & Value Objects

### Value Objects (Core)
- `SensorValue` (update SPEC 0001)
  - value (number)
  - unit (string: 'bar', 'mA', 'degC', 'boolean', etc.)
  - normalRange ({ min, max })
  - isInRange (computed: value >= min && value <= max)

- `ODXFormula` (config)
  - did (string: 'IDE00193')
  - name (string: 'Presión refrigerante')
  - type (enum: 'LINEAR' | 'LOOKUP' | 'BITFIELD')
  - formula (if LINEAR: `value = byte × scale + offset`)
  - unit (string)
  - normalRange ({ min: 5, max: 16 })

### Exceptions (Core)
- `ODXError` (fórmula no encontrada)
- `ParseError` (datos inválidos)

## Services Involved

### Infrastructure
- `ODXTranslator` implements `ISensorParser`
  - translate(did: string, rawBytes: Buffer): SensorValue
  - getFormula(did: string): ODXFormula

### Application
- `SensorReadingService` (update SPEC 0003)
  - readSensor(did): Promise<SensorValue>
  - (Ahora: openSession → read UDS → translate bytes → retorna SensorValue)

## Business Rules

- BR1: Presión normal HVAC: 5-16 bar (alarma si <2 o >25)
- BR2: Corriente válida: 0-300 mA
- BR3: Estado ON/OFF es booleano, no numérico
- BR4: Si byte es 0xFF o 0x00 (valores especiales), puede significar error ECU
- BR5: Precisión mínima: 0.1 unidades (no retornar 12.0000001 bar)

## Data Flow

```
┌─────────────────────────────────────────────────┐
│ Backend (Express)                               │
│ ┌───────────────────────────────────────────┐   │
│ │ SensorReadingService.readSensor('IDE00193')  │
│ │ ├─ UDS: openSession()                    │   │
│ │ ├─ UDS: readDataByIdentifier('IDE00193')│   │
│ │ │  → Buffer: [0x18]                     │   │
│ │ └─ UDS: closeSession()                   │   │
│ └───────────────────────────────────────────┘   │
│            ↓ Raw bytes                          │
│ ┌───────────────────────────────────────────┐   │
│ │ ODXTranslator.translate('IDE00193', [0x18]) │
│ │ ├─ Buscar fórmula IDE00193              │   │
│ │ │  { type: LINEAR, scale: 0.5, offset: 0 } │
│ │ ├─ Calcular: 0x18 × 0.5 + 0 = 12.0    │   │
│ │ ├─ Validar rango: 12.0 in [5, 16] ✓   │   │
│ │ └─ Retornar SensorValue                 │   │
│ │  { value: 12.0, unit: 'bar',           │   │
│ │    normalRange: [5, 16],                │   │
│ │    isInRange: true }                    │   │
│ └───────────────────────────────────────────┘   │
│            ↓ Valor legible                     │
│ ┌───────────────────────────────────────────┐   │
│ │ HTTP Response:                            │   │
│ │ { value: 12.0, unit: 'bar', isInRange: true }│
│ └───────────────────────────────────────────┘   │
└─────────────────────────────────────────────────┘
```

## Archivos Afectados

### Core
- ✅ `packages/backend/src/core/exceptions/odx_error.ts` (new: ODXError, FormulaNotFoundError, InvalidFormulaConfigError)
- ✅ `packages/backend/src/core/exceptions/parse_error.ts` (modified: +InvalidSensorDataError)
- ✅ `packages/backend/src/core/interfaces/sensor_parser.ts` (existing, no changes needed — already defined)

### Infrastructure
- ✅ `packages/backend/src/infrastructure/odx_formula_schema.ts` (new: Zod schemas, discriminated union)
- ✅ `packages/backend/src/infrastructure/odx_formula_strategies.ts` (new: typed strategy map, exhaustive compile-time)
- ✅ `packages/backend/src/infrastructure/odx_formula_loader.ts` (new: loadOdxFormulas() + fail-fast validation)
- ✅ `packages/backend/src/infrastructure/odx_translator.ts` (new: ODXTranslator implements ISensorParser)
- ✅ `packages/backend/src/infrastructure/odx_formulas.json` (new: config with IDE00193, IDE00201, IDE00202)

### DI Container
- ✅ `packages/backend/src/di_container.ts` (modified: binding TYPES.SensorParser → ODXTranslator singleton)

### Build
- ✅ `package.json` backend (modified: script copy:assets copies src/**/*.json to dist/)

### Shared (No changes needed)
- ✅ `packages/shared/src/dto.ts` (verified: SensorReadingDTO already has required fields)

## Deviaciones vs Plan Original

1. **Estructura del adaptador ODX**: diseño en capas (schema → strategies → loader → translator) en lugar de un único archivo `odx_translator.ts`. Ventaja: exhaustividad compile-time (OCP), mantenibilidad.
2. **Método `parse()` vs `translate()`**: la SPEC usaba `translate()`, pero `ISensorParser` ya define `parse()` → mapeado directamente.
3. **`SensorValue` VO vs `sensor_reading.ts`**: VO vive en `sensor_reading.ts`, no en `sensor_value.ts`. Propiedades: `value`, `unit`, `normalRange: [min, max]` (tupla), método `isWithinRange()` (no propiedad `isInRange`).
4. **Booleanos**: representados como `1|0` (number) con `unit: 'boolean'`, no como `boolean` primitivo (decisión D3 del Arquitecto para uniformidad).
5. **SPEC 0003 (SensorReadingService)**: descopada. ODXTranslator es autocontenido; 0003 lo consumirá vía `ISensorParser` cuando se implemente.

## Tests Requeridos

### Unit Tests
- [ ] ODXTranslator.translate() LINEAR → valor correcto
- [ ] Fórmula: value = 0x18 × 0.5 = 12.0 ✓
- [ ] Fórmula: value = 0x32 (hex 50) = 50 mA ✓
- [ ] Booleano: 0x01 = true, 0x00 = false
- [ ] Rango validation: 12.0 in [5, 16] = true
- [ ] Rango validation: 1.0 in [5, 16] = false (isInRange: false)
- [ ] DID no encontrado → throw ODXError
- [ ] Buffer vacío → throw ParseError
- [ ] Precision: retorna 12.0, no 12.000000001

### Integration Tests
- [ ] ODXTranslator con múltiples DIDs
- [ ] Lectura completa: UDS → ODX → SensorValue
- [ ] Mock: [IDE00193: 0x18] → 12.0 bar

## Esfuerzo Estimado
- [X] M (1-2 días)
- [ ] L (3-5 días)

**Wall-clock agentes esperado**: ~100-120 minutos

---

## Notas Técnicas

### ODX Formula Types

```typescript
// LINEAR: value = byte × scale + offset
{
  did: 'IDE00193',
  type: 'LINEAR',
  scale: 0.5,
  offset: 0,
  // 0x18 × 0.5 + 0 = 12.0 bar
}

// BITFIELD: extrae bits específicos
{
  did: 'IDE00202',
  type: 'BITFIELD',
  bitPosition: 0,
  // Bit 0 = estado ON/OFF
  // 0x01 → bit 0 = 1 → true
}

// LOOKUP TABLE: mapeo valor → significado
{
  did: 'IDE00301',
  type: 'LOOKUP',
  table: {
    '0x00': 'Idle',
    '0x01': 'Running',
    '0x02': 'Error'
  }
}
```

### ODX Config File

```json
// packages/backend/src/infrastructure/odx_formulas.json
{
  "IDE00193": {
    "name": "Presión Refrigerante HVAC",
    "type": "LINEAR",
    "scale": 0.5,
    "offset": 0,
    "unit": "bar",
    "normalRange": { "min": 5, "max": 16 }
  },
  "IDE00201": {
    "name": "Corriente N280 Compresor",
    "type": "LINEAR",
    "scale": 1,
    "offset": 0,
    "unit": "mA",
    "normalRange": { "min": 0, "max": 300 }
  },
  "IDE00202": {
    "name": "Estado Activación Compresor",
    "type": "BITFIELD",
    "bitPosition": 0,
    "unit": "boolean",
    "normalRange": null
  }
}
```

### Implementation Pattern

```typescript
// packages/backend/src/infrastructure/odx_translator.ts
import { ISensorParser } from '@/core/interfaces'
import { SensorValue } from '@/core/value_objects'
import formulas from './odx_formulas.json'

@injectable()
export class ODXTranslator implements ISensorParser {
  translate(did: string, rawBytes: Buffer): SensorValue {
    const formula = formulas[did]
    if (!formula) throw new ODXError(`DID ${did} not found`)
    if (!rawBytes || rawBytes.length === 0) throw new ParseError('Invalid data')

    let value: number
    switch (formula.type) {
      case 'LINEAR':
        value = rawBytes[0] * formula.scale + formula.offset
        break
      case 'BITFIELD':
        value = (rawBytes[0] >> formula.bitPosition) & 1
        break
      // ... otros tipos
    }

    // Redondear a precision
    value = Math.round(value * 10) / 10

    const isInRange = formula.normalRange
      ? value >= formula.normalRange.min && value <= formula.normalRange.max
      : true

    return {
      value,
      unit: formula.unit,
      normalRange: formula.normalRange,
      isInRange
    }
  }
}
```

## Decisiones de Diseño

- **JSON config**: Fácil de actualizar sin recompilar
- **Multiple formula types**: Future-proof para Bosch ODX loader
- **SensorValue VO**: Encapsula lógica de rango, no ParseResult genérico
- **Precision rounding**: Evita 12.000000001 en pantalla
- **Exceptions específicas**: ODXError vs ParseError vs TimeoutError

## Roadmap Futuro

- **Fase 2**: Cargar formulas de archivo ODX real (Bosch format)
- **Fase 3**: DB-backed formula storage (agregar DIDs sin code change)
- **Fase 4**: Predictive analytics (curvas de presión vs tiempo)
- **BR4 (descopada)**: Plausibility flags para 0xFF/0x00 como error ECU (decisión D10 del Arquitecto — depende de análisis DID específico)

## Reconciliación con el dominio actual (Paso 1 — 2026-07-03)

Verificado contra `packages/backend/src` real antes de orquestar. Discrepancias encontradas y decisiones de alcance:

1. **SPEC 0003 (UDS Handler) NO está implementada** — está en `specs/active/` pero no existen `uds_handler.ts`, `UDSResponse` ni `SensorReadingService` en el código. Por tanto:
   - Se **descopa** de esta SPEC el "update" a `application/services/sensor_reading_service.ts` (no existe nada que actualizar) y el test de integración "Lectura completa: UDS → ODX → SensorValue".
   - `ODXTranslator` es autocontenido (`did + Buffer → SensorValue`) y se implementa standalone; SPEC 0003 lo consumirá vía `ISensorParser` cuando se implemente.
2. **`ISensorParser` ya existe** (`core/interfaces/sensor_parser.ts`) con firma `parse(did: string, rawBytes: Buffer): SensorValueLike` — el método de la SPEC (`translate`) se mapea al existente `parse`. No se renombra la interfaz.
3. **`SensorValue` ya existe** en `core/value_objects/sensor_reading.ts` (no en `sensor_value.ts` como dice la SPEC): el rango es tupla `[min, max]` (no `{min, max}`), y out-of-range se expone vía método `isWithinRange()` (no propiedad `isInRange`). Los CAs se interpretan contra la API real. `value` es `number`: el estado ON/OFF (CA3) se representa como `1/0` con `unit: 'boolean'` (decisión final del Arquitecto).
4. **`ParseError` ya existe** como clase base abstracta en `core/exceptions/parse_error.ts` — los nuevos errores (`ODXError`, buffer inválido) deben integrarse con esa jerarquía, no crear un `parse_error.ts` nuevo.
5. **`SensorReadingDTO` ya existe** en `packages/shared/src/dto.ts` con `status: 'OK' | 'OUT_OF_RANGE'` — verificar si realmente necesita cambios en vez de asumir el "update".
6. **`di_container.ts` ya reserva `TYPES.SensorParser`** — el binding de `ODXTranslator` va ahí.
7. `infrastructure/odx_translator.ts` figura como "update" en la SPEC pero **no existe** → es archivo nuevo.

## Retrospective

_(Completada por Agente Retrospective post-implementación)_

### Qué salió mal
- **Tests + Dev golpearon el límite de sesión de la cuenta a mitad de ejecución paralela**: ambos informes finales se perdieron ("You've hit your session limit"), sin señal explícita de si el trabajo había terminado o quedado a medias. No fue un fallo de proceso de la SPEC ni del diseño — fue un límite de infraestructura de la cuenta, pero sí generó un momento de incertidumbre real para el orquestador (¿relanzar a ciegas o verificar primero?).
- **Docs escribió la entrada de SPEC 0004 en `docs/RETROSPECTIVE.md`** (overstep de alcance): el prompt del orquestador le pidió "consolidar documentación" y Docs interpretó que el log de retrospectiva entraba en ese alcance, cuando esa sección es competencia exclusiva del Agente Retrospective. La entrada que dejó no conocía el incidente del límite de sesión, ni el paralelo Tests/Dev verde a la primera, ni el cambio de modelo fable→opus del Arquitecto — información que solo el orquestador tenía porque vivió la cronología completa.
- **Docs reportó un conflicto de esquema en `PROJECT_METADATA.json`** ("file was modified by a linter to a different schema structure... my edits were overwritten") sin dejar claro qué quedó realmente persistido. Verificado en esta pasada: el archivo seguía con los datos de SPEC 0002 (`completed: 2`, `total: 8`) sin ninguna entrada de 0004 en `completed_list`, ni actualización de `active_list`/`backlog_list` reflejando 0003 activa y solo 3 items en backlog — el conflicto de Docs efectivamente se tradujo en datos obsoletos, no solo en una advertencia cosmética.

### Qué se puede mejorar/optimizar
- **Recuperación ante cortes de agente sin relanzar a ciegas**: cuando Tests y Dev perdieron su informe final por límite de sesión, el orquestador inspeccionó el disco (6 archivos de producción + binding DI + copy:assets + 3 archivos de test + extensión de `di_container.test.ts`) y corrió él mismo typecheck + suite en vez de re-ejecutar ambos agentes desde cero. Resultado: ahorro de una re-ejecución completa de 2 agentes, y confirmación de que el trabajo en disco ya estaba completo y correcto (191/191 tests, typecheck limpio). Este patrón merece quedar documentado como procedimiento estándar, no como improvisación puntual (ver acción sobre CLAUDE.md abajo).
- **Contratos exactos del Arquitecto como habilitador del paralelo verde-a-la-primera**: Tests y Dev trabajaron en archivos disjuntos (`tests/unit/*` vs `src/*`) sin verse entre sí, y aun así 191/191 tests pasaron a la primera sin ninguna iteración rojo→verde. La causa raíz identificable es que el diseño del Arquitecto (12 decisiones D1-D12) especificó firmas, nombres de excepciones y contratos con precisión suficiente para que ambos agentes, sin coordinación directa, produjeran código y tests compatibles. Esto no fue suerte — es un patrón replicable que vale la pena nombrar explícitamente en el workflow.
- **Delimitar el alcance de Docs vs Retrospective**: la instrucción "consolida documentación" es ambigua respecto a si incluye el log de proceso. Debe excluirse explícitamente.
- **Verificación de PROJECT_METADATA.json tras conflictos reportados por un agente**: cuando un agente (cualquiera, no solo Docs) reporta que su escritura fue sobreescrita o entró en conflicto, la siguiente pasada (en este caso, Retrospective) debe verificar el contenido real del archivo, no asumir que el conflicto se resolvió correctamente solo porque el agente lo mencionó. Confirmado aquí: el archivo había quedado desactualizado.

### Precisión de estimación
- Estimado SPEC: M (1-2 días persona) / ~100-120 min wall-clock de agentes.
- Real: **~28 minutos de wall-clock de agentes activos sumados** (Arquitecto ~8 + Tests ~5-6 + Dev ~5-6 en paralelo con Tests + Review ~2.5 + Docs ~6.5), más el tiempo de orquestación/verificación del propio orquestador (no medido con precisión, pero menor que el trabajo de agentes).
- Desviación: **significativa** — el real activo de agentes está ~4x por debajo del estimado de 100-120 min. Nota de interpretación: Tests y Dev corrieron en paralelo (no se suman linealmente al wall-clock percibido por el usuario), y la estimación original probablemente asumía ejecución más secuencial o con más iteraciones de ida y vuelta que las que realmente ocurrieron (aquí: cero iteraciones rojo→verde). No hay evidencia suficiente todavía (solo 2 datos: SPEC 0001 ~100 min real vs ~90-120 estimado, alineado; SPEC 0004 ~28 min activos vs 100-120 estimado, muy por debajo) para saber si el patrón se repetirá — podría ser específico de esta feature (diseño del Arquitecto inusualmente preciso + paralelismo efectivo) en vez de una sobreestimación sistemática del proceso. Se añade nota de calibración en CLAUDE.md §4.1 con ambos datos, sin convertirla todavía en ajuste automático del estimado.

### Patrones para skill reutilizable
1. `zod-discriminated-union-strategy`: Zod + mapa tipado para exhaustividad compile-time — ya documentado por Docs, confirmado aquí como patrón de proceso válido (permitió que Review no encontrara violaciones OCP).
2. `fail-fast-config-loader`: loader con validación Zod + singleton DI, candidato directo para cualquier feature futura que cargue config JSON en runtime (0005, 0007).
3. **Nuevo — `disk-state-recovery-on-agent-cutoff`**: procedimiento de recuperación cuando un agente pierde su informe final por corte de sesión (inspeccionar archivos + timestamps en disco, correr verificación propia antes de decidir relanzar). No es un patrón de código, sino un patrón de proceso de orquestación — candidato a convertirse en pasos explícitos reutilizables en `/orchestrate-feature` de cualquier proyecto, no solo Coche.

### Acción sobre CLAUDE.md / templates
- ✅ **Aplicado** — §4.2: añadida nota de recuperación ante cortes de agente (inspeccionar disco + verificar antes de relanzar).
- ✅ **Aplicado** — §4.2: documentado el patrón de contratos exactos + archivos disjuntos que permitió que el paralelo Tests+Dev saliera verde a la primera.
- ✅ **Aplicado** — §4.2 (nota bajo el Agente Docs): excluido explícitamente `docs/RETROSPECTIVE.md` del alcance de Docs — pertenece a Retrospective.
- ✅ **Aplicado** — §4.1: nota de calibración de wall-clock con los dos datos disponibles (0001 alineado, 0004 muy por debajo), sin convertirla en regla automática — insuficiente evidencia todavía.
- ⚠️ **Señalado, NO aplicado** — la práctica de diffear "Archivos Afectados"/"Services Involved" contra el árbol real antes de mover una SPEC a `completed/` (propuesta en retrospectiva de SPEC 0002, marcada como pendiente de confirmación del usuario en §4.2 de CLAUDE.md) **sí se ejecutó en esta orquestación** vía instrucción explícita del orquestador, y funcionó bien (ver sección "Deviaciones vs Plan Original" arriba, con 5 desviaciones documentadas con precisión). Se recomienda al usuario confirmarla como paso permanente del Agente Docs — pero esa confirmación sigue pendiente y no se aplica aquí unilateralmente, tal como pedía la nota original.
