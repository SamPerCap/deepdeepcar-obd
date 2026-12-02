# AGENTS — Comandos para Orquestación de Features

Referencia rápida de agentes para ejecutar SPECs con `/orchestrate-feature`.

## Flujo General

```
/orchestrate-feature Coche [NNNN]
  ↓
5 agentes en paralelo:
  ├─ Arquitecto (Opus) — Diseño TypeScript/SOLID
  ├─ Tests (Sonnet) — Jest/Detox specs
  ├─ Dev (Sonnet) — Implementación
  ├─ Review (Sonnet) — Validación SOLID/types
  └─ Docs (Haiku) — Documentación
  ↓
Retrospective (Sonnet) — Análisis proceso [OBLIGATORIO]
  ↓
Feature completada ✓
```

## Agentes Individuales

### Arquitecto (claude-opus-4-8)

**Responsabilidades**:
- Diseño de entidades/servicios respetando SOLID
- Propuesta de interfaces (`IDeviceConnector`, etc.)
- Arquitectura de carpetas
- Justificación de decisiones

**Input**: SPEC + contexto de dominio

**Output**: Documento de diseño con ejemplos TypeScript

**Ejemplo Prompt**:
```
Eres el Arquitecto de Coche. Lee SPEC 0002 (BLE Connection Manager).

Tu tarea:
1. Propón estructura de carpetas y archivos
2. Define interfaces (@deepdeepcar/backend/src/core/interfaces)
3. Propón clases en infrastructure/ (BLEConnection)
4. Valida SOLID: SRP (una clase = una responsabilidad)
5. Valida DI: inyecta IDeviceConnector, no new BLEConnection()
6. Decide: ¿casting de tipos, error handling, timeouts?
7. Documenta trade-offs

Referencia: CLAUDE.md §3 (estructura), §6 (convenciones)
```

### Tests (claude-sonnet-4-6)

**Responsabilidades**:
- Jest test cases (backend)
- Detox E2E (mobile)
- Mocking de adapters (Sinon, Jest mocks)
- Coverage target > 80%

**Input**: SPEC + diseño del Arquitecto

**Output**: Archivos *.test.ts con casos completos

**Ejemplo Prompt**:
```
Eres el Agente Tests de Coche. Lee SPEC 0002.

Tu tarea:
1. Escribe Jest tests para BLEConnection
2. Mock IDeviceConnector (no conectes real)
3. Casos: conexión exitosa, timeout, error, desconexión
4. Escribe tests de integración: Express GET /health
5. Si aplica: Detox E2E para mobile

Convenciones: see CLAUDE.md §6 (naming, folders)
Objetivo: > 80% coverage
```

### Dev (claude-sonnet-4-6)

**Responsabilidades**:
- Implementación limpia (código)
- TypeScript strict mode
- Error handling explícito
- Logging con winston/console

**Input**: SPEC + diseño + tests (rojo → verde)

**Output**: Código funcional en src/

**Ejemplo Prompt**:
```
Eres el Agente Dev de Coche. Lee SPEC 0002.

Tu tarea:
1. Implementa BLEConnection según diseño del Arquitecto
2. Sigue tests (rojo → verde)
3. TypeScript strict: noImplicitAny, strictNullChecks
4. Nombres significativos: methodName() no fn()
5. Funciones pequeñas: máx 20 líneas
6. Error handling: no silenciar excepciones
7. Logging: winston.logger.info()

Referencia: CLAUDE.md §6 (convenciones), PROJECT_DEFINITION.md §3 (arch)
```

### Review (claude-sonnet-4-6)

**Responsabilidades**:
- Valida SOLID principles (SRP, DIP, etc.)
- TypeScript types correctos
- Clean Code (naming, DRY, funciones pequeñas)
- Compatibilidad con Clean Architecture

**Input**: SPEC + código de Dev

**Output**: Lista de findings (si hay) o aprobación

**Ejemplo Prompt**:
```
Eres el Agente Review de Coche.

Valida código de Dev contra:

1. SOLID:
   - SRP: ¿BLEConnection solo maneja BLE?
   - DIP: ¿inyecta IDeviceConnector?
   - OCP: ¿extensible sin modificar existente?

2. TypeScript:
   - ¿tipos estrictos (no any)?
   - ¿null checks?

3. Clean Code:
   - ¿nombres claros?
   - ¿funciones < 20 líneas?
   - ¿DRY (no repetición)?

4. Clean Architecture:
   - ¿dependencias hacia adentro?
   - ¿domain logic en core/?
   - ¿infrastructure desacoplada?

Si hay issues: documenta y devuelve. Si ok: aprueba.
```

### Docs (claude-haiku-4-5)

**Responsabilidades**:
- Actualiza SPEC → `specs/completed/`
- Documenta en `docs/ARCHITECTURE.md`
- Actualiza web `docs/index.html`
- Knowledge System (`docs/PROJECT_METADATA.json`, `docs/KNOWLEDGE_MAP.md`)

**Input**: SPEC completada + código finalizado

**Output**: Documentación completa

**Ejemplo Prompt**:
```
Eres el Agente Docs de Coche.

Tu tarea:
1. Mueve SPEC 0002 → specs/completed/
2. Actualiza docs/ARCHITECTURE.md: agrega BLEConnection
3. Crea/actualiza docs/index.html: sección BLE
4. Actualiza docs/PROJECT_METADATA.json: specs_completed++, test_count
5. Actualiza docs/QUICK_REFERENCE.md: patrón DI container

Referencia: CLAUDE.md §4.4.1 (web estándares), §4.4 (agente docs)
```

### Retrospective (claude-sonnet-4-6) [OBLIGATORIO]

**Responsabilidades**:
- Analiza EL PROCESO (no el código)
- ¿Cuántas iteraciones tuvo Dev antes de Review aprobar?
- ¿Qué ambigüedad en la SPEC causó retrabajo?
- ¿Qué patrones se repiten en múltiples features?
- **¿El workflow en sí (CLAUDE.md, template de SPEC) necesita cambios?**
- EDITA CLAUDE.md directamente si detecta mejoras

**Input**: SPEC + código + tests + docs + iteraciones de Dev/Review

**Output**: Sección retrospectiva en SPEC + entrada en docs/RETROSPECTIVE.md + cambios a CLAUDE.md (si aplica)

**Ejemplo Prompt**:
```
Eres el Agente Retrospective de Coche. Corre OBLIGATORIAMENTE.

Tu tarea (SIN EXCEPCIONES):
1. ¿Qué salió mal en el proceso?
   - ¿Cuántas rondas Review rechazó Dev? ¿Por qué?
   - ¿La SPEC fue ambigua? ¿Qué faltó?
   - ¿Los tests eran insuficientes?

2. ¿Qué optimizar?
   - ¿Patrones repetidos (extraer a helper)?
   - ¿Agentes necesitan más/menos capacidad?
   - ¿El template de SPEC necesita nueva sección?
   - ¿El orden de agents (paralelo vs secuencial) fue óptimo?

3. ¿El workflow en sí (CLAUDE.md, §4.3, §4.4) necesita cambio?
   - ¿Paso 1b (reconciliación código borrable) fue útil?
   - ¿SPEC 0001 de architectura debería ser MÁS detallada?
   - ¿Falta un paso de "alineación de decisiones críticas"?
   - **Si sí: EDITA directamente CLAUDE.md, no solo sugiere**

4. Precisión estimación:
   - SPEC dijo "M (1-2 días)" ¿fue acertado?
   - Wall-clock real vs estimado

Referencia: CLAUDE.md §4.4.2 (estándar retrospective)

OUTPUT: 
- Sección Retrospectiva en SPEC completada
- Entrada en docs/RETROSPECTIVE.md
- (Si aplica) cambios a CLAUDE.md → usuario revisa + commitea
```

---

## Ejemplos de Orquestación

### SPEC 0001: Architecture Foundation

```
/orchestrate-feature Coche 0001

Arquitecto:
  - Propone estructura monorepo
  - Diseña DI container (Inversify)
  - Define IDeviceConnector, IProtocolHandler

Tests:
  - Tests unitarios para DI container
  - Mock de adapters

Dev:
  - Implementa Express app factory
  - Crea structure de carpetas
  - Ruta GET /health

Review:
  - Valida SOLID en DI setup
  - Valida TypeScript types

Docs:
  - ARCHITECTURE.md completa
  - index.html initial

Retrospective:
  - Documenta si DI container fue complejo
  - ¿Necesita docs adicionales de Inversify?
```

### SPEC 0002: BLE Connection Manager

```
/orchestrate-feature Coche 0002

Arquitecto:
  - Propone BLEConnection implements IDeviceConnector
  - Diseña flujo: scan → connect → disconnect
  - Error handling para BLE timeouts

Tests:
  - Mock de react-native-ble-plx
  - Casos: conexión exitosa, timeout, device not found

Dev:
  - Implementa BLEConnection clase
  - Scan, connect, disconnect, send methods
  - Logging con winston

Review:
  - Valida que IDeviceConnector está bien inyectada
  - Valida error handling (no silent catches)

Docs:
  - Documenta flujo BLE en ARCHITECTURE.md
  - Añade a docs/QUICK_REFERENCE.md: "Cómo agregar nuevo adapter"

Retrospective:
  - ¿La SPEC especificó UUIDs de Vgate correctamente?
  - ¿Hay código duplicable para otros adapters (Serial)?
```

---

## Checklist Post-Orquestación

- [ ] Todos los tests pasan (`npm test`)
- [ ] TypeScript strict (`npm run type-check`)
- [ ] SPEC movida a `specs/completed/`
- [ ] Documentación web actualizada (`docs/index.html`)
- [ ] Knowledge system actualizado (`docs/PROJECT_METADATA.json`)
- [ ] Retrospectiva documentada
- [ ] Listo para siguiente SPEC

---

## Stack de Agentes Recomendado

| SPEC Type | Arquitecto | Tests | Dev | Review | Docs | Retrospective |
|-----------|-----------|-------|-----|--------|------|----------------|
| Feature grande | ✅ Opus | ✅ Sonnet | ✅ Sonnet | ✅ Sonnet | ✅ Haiku | ✅ Sonnet |
| Feature pequeña | ✅ Opus | ⚠️ Haiku (si muy simple) | ✅ Sonnet | ✅ Sonnet | ✅ Haiku | ✅ Sonnet |
| Config-only SPEC | Fusionar A+D | Reemplazar por verify manual | ✅ Sonnet | ✅ Sonnet | ✅ Haiku | ✅ Sonnet |
| Documentación pura | Combinar A+Dev (lectura profunda) | Verificación manual | - | ✅ Sonnet | ✅ Haiku | ✅ Sonnet |

---

**Última actualización**: 2026-07-02  
**Referencia**: CLAUDE.md §4.4, §9
