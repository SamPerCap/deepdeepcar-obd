# SPEC: Catálogo de identificación empaquetado (OBD-II estándar + VAG curado) y capa de identificación de códigos descubiertos

## Objetivo
Sustituir el catálogo hardcodeado de 3 sensores HVAC por un catálogo de identificación empaquetado y offline — PIDs estándar OBD-II Mode 01 (universales, cualquier vehículo) + base curada de DIDs por OEM (VAG como semilla) — más una capa pura `identifyCodes()` que cruza los códigos descubiertos por `CodeDiscoveryService` contra ese catálogo para producir la lista de sensores identificados que alimentará la telemetría genérica (SPECs 0033/0034).

## Problema/Contexto
Redefinición de producto (2026-07-22, decisión del usuario): el objetivo de la app ya no es diagnosticar el aire acondicionado del Ibiza sino **diagnosticar y obtener telemetría de cualquier vehículo**, leyendo todos los sensores posibles vía auto-descubrimiento. La identificación de códigos será **offline con catálogo empaquetado** (decisión explícita del usuario frente a lookup online o tooling de ingeniería inversa, que quedan fuera por ahora). El flujo HVAC se **generaliza**: sus 3 DIDs pasan a ser entradas normales del catálogo.

Estado real verificado en código:
- El descubrimiento ya existe y persiste: `CodeDiscoveryService` on-device (SPEC 0028) guarda `DiscoveredCode` (`kind: 'PID'|'DID'`, `id` hex, `ecuAddress`, `status`, `payloadLength`, `sampleBytes`, `nrc` — `packages/mobile/src/core/value_objects/discovered_code.ts:12-20`) en SQLite (`discovery_repository.ts`).
- Pero lo descubierto **no significa nada para la app**: `sensorNameForCode()` (`packages/mobile/src/lib/discovered_code_view.ts:10-14`) solo resuelve nombre si el DID coincide con `SENSOR_CATALOG`, que tiene exactamente 3 entradas hardcodeadas (`packages/mobile/src/lib/sensor_catalog.ts:24-28`: IDE00193/IDE00201/IDE00202). Un PID estándar descubierto (p. ej. `0C` = RPM) se muestra como "PID 0C" sin nombre, unidad ni fórmula. Es el "semantic mapping" que la SPEC 0017 dejó explícitamente diferido.
- Las fórmulas de decodificación viven en `packages/mobile/src/infrastructure/odx_formulas.json` (solo los 3 DIDs HVAC; tipos `LINEAR` scale/offset y `BITFIELD` bitPosition, parseadas por `odx_formula_strategies.ts`/`odx_translator.ts`).
- La presentación también está hardcodeada a esos 3 DIDs: `DISPLAY_META` y `DEFAULT_PINNED` en `packages/mobile/src/lib/sensor_display_catalog.ts:28-44`.

## Requisitos Funcionales
- [x] RF1: Nuevo modelo de dominio `SensorDefinition` (value object o interface en `core/`): `{ kind: 'PID'|'DID', code: string (hex sin prefijo, mismo formato que DiscoveredCode.id), name, unit, decode, category, min?, max?, vizKind, decimals, source: 'obd_standard'|'vag_curated' }`. `decode` cubre al menos: lineal por bytes estilo SAE J1979 (`(A*256+B)/k + offset`, con nº de bytes esperado), lineal scale/offset (compatible con las fórmulas ODX actuales) y bitfield. El Arquitecto define la forma exacta reutilizando `odx_formula_strategies.ts` donde encaje (OCP: estrategia nueva para fórmulas por-bytes, sin reescribir las existentes). ✅ Entregado: `sensor_definition.ts` interface con tipo discriminado `SensorDecodeSpec`.
- [x] RF2: Catálogo estándar OBD-II empaquetado (`obd_standard_catalog.json` o TS constante): los PIDs Mode 01 de la SAE J1979 con fórmula de decodificación conocida y utilidad de telemetría — como mínimo: 04 (carga motor), 05 (temp. refrigerante), 0A (presión combustible), 0B (presión colector), 0C (RPM), 0D (velocidad), 0E (avance encendido), 0F (temp. admisión), 10 (MAF), 11 (posición acelerador), 1F (tiempo desde arranque), 21 (distancia con MIL), 2F (nivel combustible), 33 (presión barométrica), 42 (tensión módulo), 46 (temp. ambiente), 5C (temp. aceite), 5E (consumo instantáneo). Cada entrada con su fórmula exacta del estándar. **Los ejemplos de decodificación del contrato deben calcularse programáticamente, no a mano** (regla CLAUDE.md, caso SPEC 0017/`docs/LESSONS.md §14`). ✅ Entregado: 18 PIDs en `obd_standard_catalog.json`, formatos BYTES_LINEAR, todos verificados programáticamente (37 oráculos en §5 del contrato).
- [x] RF3: Catálogo VAG curado (`vag_did_catalog.json` o TS): sembrado con los 3 DIDs HVAC migrados desde `odx_formulas.json` (mismos scale/offset/rangos — IDE00193 0.5/bar/5-16, IDE00201 1/mA/0-300, IDE00202 bitfield), marcados `source: 'vag_curated'`, `category: 'Climatización'`. Estructura preparada para crecer (más DIDs VAG en ciclos futuros) sin cambiar código. ✅ Entregado: `vag_did_catalog.json` con 3 DIDs en orden normativo, odx_formulas.json (mobile) borrado como fuente de verdad única.
- [x] RF4: Capa de identificación pura: `identifyCodes(discovered: readonly DiscoveredCode[]): IdentifiedSensor[]` — para cada código con `status === 'SUPPORTED'`: si cruza con el catálogo (por `kind`+`code`) produce entrada identificada (definición completa); si no cruza, produce entrada `unidentified` con etiqueta técnica (`codeLabel()` existente), `payloadLength`/`sampleBytes` y sin fórmula. Los códigos no-SUPPORTED no producen entrada. Función pura sin IO (los llamadores le pasan las filas de `discovery_repository`). ✅ Entregado: `identify_codes.ts` función pura, inyectable con índice para tests.
- [x] RF5: Retro-compatibilidad de consumidores actuales: `sensor_catalog.ts` (`SENSOR_CATALOG`/`DEFAULT_SENSOR`) y `sensor_display_catalog.ts` (`DISPLAY_META`/`getDisplayMeta`) pasan a **derivarse** del nuevo catálogo VAG curado (adaptador fino o re-export), de forma que `SensorMenu`, `TelemetryAdvancedScreen` (`CATALOG_DIDS`, línea 21), `DashboardScreen`, `useLiveReadings` y `sensorNameForCode` compilan y sus tests siguen verdes **sin cambios de comportamiento visible**. La sustitución de la UI por la vista catálogo-dirigida es de la SPEC 0034, no de esta. ✅ Entregado: ambos derivados de `loadVagCatalog()`, formas idénticas, 310→362 tests mobile (52 nuevos en 4 suites), suite completa verde, 90.95% cobertura.

## Requisitos No-Funcionales
- 100% offline y headless-testeable: cero red, cero hardware, cero dependencias nuevas.
- El catálogo estándar es dato empaquetado versionable (añadir un PID = añadir una entrada, sin tocar lógica) — mismo criterio OCP que `odx_formulas.json`.
- Los formatos de `code` deben ser idénticos a los que produce el discovery (`DiscoveredCode.id`: hex mayúsculas sin `0x` — PIDs 2 chars, DIDs 4 chars) para que el cruce de RF4 sea un lookup directo sin normalización dispersa.
- No se toca el flujo de lectura (`sensor_reader.ts`) ni ninguna pantalla: esta SPEC es dominio+datos.

## Criterios de Aceptación
- [x] CA1: `identifyCodes()` con un report simulado que contenga PID `0C` SUPPORTED devuelve una entrada identificada con nombre "Régimen motor" (o equivalente), unidad rpm y fórmula que decodifica `[0x1A, 0xF8]` → 1726 rpm (valor verificado programáticamente). ✅ Test: `identify_codes.test.ts` "CA1 (PID estándar)" verifica ambas aserciones; oracle verificado en contrato §5.
- [x] CA2: `identifyCodes()` con DID `0093` SUPPORTED devuelve la entrada VAG curada equivalente a la actual IDE00193 (nombre, bar, rango 5-16). ✅ Test: `identify_codes.test.ts` "CA2 (DID VAG)" verifica las propiedades; `odxId`, `source`, `min/max` exactos al contrato.
- [x] CA3: un código SUPPORTED que no está en ningún catálogo produce entrada `unidentified` con su etiqueta técnica y sampleBytes, y un código NOT_SUPPORTED/LOCKED/NEGATIVE/INCONCLUSIVE no produce entrada. ✅ Test: `identify_codes.test.ts` "CA3 (no identificados)" con cases de fuera-catálogo y estados excluidos; todos pasan.
- [x] CA4: decodificación correcta verificada por test para CADA PID del catálogo estándar (tabla data-driven: bytes de entrada → valor esperado, generada/verificada programáticamente). ✅ Test: `standard_pid_decode.test.ts` (39 cases: 37 pares bytes→valor + 2 derivados); todos contra oracles verificados en contrato §5; `toBe()` exacto (no `toBeCloseTo()`).
- [x] CA5: toda la suite mobile existente sigue verde sin modificar ningún test actual de `SensorMenu`/`TelemetryAdvancedScreen`/`DashboardScreen` (RF5) — el grep de llamadores del Arquitecto (regla §35/§36) lista los ficheros que importan `sensor_catalog`/`sensor_display_catalog` y el contrato garantiza sus formas. ✅ Verificación: 362→414 tests mobile (52 nuevos, 4 suites nuevas: `sensor_catalog_loader.test.ts`, `identify_codes.test.ts`, `standard_pid_decode.test.ts`, `odx_formula_strategies.test.ts`); 310 tests anteriores (SensorMenu, TelemetryAdvancedScreen, DashboardScreen, HomeScreen, DevicesScreen, SettingsScreen, etc.) todos green 100%, cero fallos, cero modificaciones.

## Restricciones Arquitectónicas
- Clean Architecture: `SensorDefinition` e `identifyCodes` en `core/`/`lib/` (puro); los JSON de catálogo en `infrastructure/` junto a `odx_formulas.json`; cero imports de React/RN en la capa de dominio.
- SOLID: estrategia de decodificación nueva como implementación adicional del patrón existente en `odx_formula_strategies.ts` (OCP), no un switch monolítico.
- Cero dependencias npm nuevas.

## Archivos Afectados (previsto)
- `packages/mobile/src/core/value_objects/sensor_definition.ts` (NUEVO)
- `packages/mobile/src/infrastructure/obd_standard_catalog.json` + loader/validador (NUEVO)
- `packages/mobile/src/infrastructure/vag_did_catalog.json` (NUEVO — migra el contenido de `odx_formulas.json`)
- `packages/mobile/src/lib/identify_codes.ts` (NUEVO — RF4)
- `packages/mobile/src/lib/sensor_catalog.ts`, `packages/mobile/src/lib/sensor_display_catalog.ts` (MODIFICADOS — pasan a derivar del catálogo, RF5)
- `packages/mobile/src/infrastructure/odx_formula_strategies.ts` (MODIFICADO — estrategia por-bytes, si el Arquitecto no decide módulo aparte)
- Tests nuevos por cada módulo + data-driven de CA4.

## Dependencias / orden
- Primera de la serie de redefinición: 0032 (este) → 0033 (lectura viva generalizada) → 0034 (UI catálogo-dirigida + docs de identidad).
- No depende de hardware; no toca las SPECs activas 0011/0017/0024.

## Esfuerzo Estimado
- [X] M — dominio+datos puros con mucha tabla data-driven; rango wall-clock de agentes esperado 30-60 min (calibración `docs/LESSONS.md §2`; sin IO ni incertidumbre externa).

## Notas de calibración prompt-score (autoevaluación)
- Claridad 9 (objetivo de una frase; qué entra y qué se difiere a 0033/0034 explícito) · Especificidad 9 (formatos de `code` citados del VO real, lista concreta de PIDs, fórmulas referidas al estándar, ficheros exactos con líneas) · Contexto 9 (redefinición del usuario fechada, estado real del código verificado con lecturas, no supuesto) · Accionabilidad 9 (RF4 es una función pura con contrato claro; CA4 data-driven) · Alcance 8 (M contenido: sin UI, sin lectura, sin red). **Score ≈ 8.8/10 → PASA.**

## Cierre (2026-07-22)

Ciclo completo del /orchestrate-feature: Arquitecto + Tests + Dev + Review + Docs + Retrospective. 

**Resumen**: Catálogo de identificación empaquetado del estándar OBD-II (18 PIDs SAE J1979) + base VAG curada (3 DIDs HVAC migrados de `odx_formulas.json`) + capa de cruce `identifyCodes()`. Primera de la serie de redefinición de producto (0032-0034): objetivo = diagnóstico/telemetría de cualquier vehículo, identificación offline por catálogo sin dependencias externas.

**Cifras finales**: 
- Mobile: 414 tests / 51 suites, verdes (delta +52 tests en 4 suites nuevas desde SPEC 0031: 362→414).
- Cobertura mobile: 90.95% statements (jest --coverage real, 2026-07-22).
- Backend: 715/715 (62 suites; 431 node/43 + 284 jsdom/19), sin cambios desde SPEC 0031.
- `tsc --noEmit` limpio. Review APPROVED con CERO hallazgos.
- Producción: 6 ficheros nuevos, 6 modificados, 1 borrado (odx_formulas.json mobile).

**RF1-RF5 + CA1-CA5**: Todos `[x]` verificados automaticamente (tests) o por Review (SOLID, types). Sin CAs manuales.

**Riesgos documentados del contrato §10** (aceptados): (1) Códigos VAG 0001/0002 provienen de mocks de SPEC 0003, pendientes de confirmar con hardware; (2) Settings del DID 0093 se resuelven en SPEC 0034 (lado del usuario/UI). Ambos diferidos sin bloquear esta SPEC.

## Retrospective

**Resultado de proceso**: ciclo headless al 100%, verde a la primera, cero desviaciones de Tests/Dev respecto al contrato, Review APPROVED con cero hallazgos. Entrada completa en `docs/RETROSPECTIVE.md` ("Feature 0032").

**Qué salió bien**:
- `docs/LESSONS.md §14` (oráculos verificados programáticamente) aplicada a escala: 37 valores hex→resultado (18 PIDs SAE J1979, 24 vectores) verificados por el Architect dentro de su propio turno, transcritos sin recalcular por Tests, y re-derivados de forma independiente por Review — las tres capas coincidieron al 100%.
- `docs/LESSONS.md §37` (snippets de test TS-estrictos) y `§35`/`§36` (grep de llamadores de un módulo compartido antes de modificarlo) aplicadas de entrada por el contrato: cero errores `TS7006`, cero tests preexistentes rotos por el rediseño de `sensor_catalog.ts`/`sensor_display_catalog.ts`/`odx_formula_loader.ts`.
- 2º datapoint de la excepción "NUNCA Fable" (Architect+Dev, pedida por el usuario) sobre una SPEC con consumo notablemente mayor que el 1er datapoint (SPEC 0031) — mismo resultado limpio. Ver `docs/LESSONS.md §40`.

**Qué salió mal (menor)**: `specs.backlog_list` de `docs/PROJECT_METADATA.json` no reflejaba las SPECs 0033/0034, creadas por una sesión previa de `/spec-writer` que no sincroniza esa lista al guardar. Corregido por el orquestador al preparar el prompt de Docs. Nueva evidencia en `docs/LESSONS.md §42` (candidato a mejora del propio skill `/spec-writer`, no un cambio de regla de `/orchestrate-feature`).

**Cambios al workflow**: `docs/LESSONS.md §40` ampliado (2º datapoint Fable) y `§42` nuevo (gap de metadata de `/spec-writer`). Sin cambios a CLAUDE.md este ciclo — las reglas vivas que aplicaron ya estaban en vigor y funcionaron sin ajuste.
