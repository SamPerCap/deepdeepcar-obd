# SPEC: Local Data Persistence (SQLite) — persistencia offline de lecturas

## Objetivo
Guardar en SQLite local (mobile) el historial de lecturas de sensores para análisis offline: el Dashboard persiste cada lectura, el gráfico de historial puede leerse desde disco (sobrevive a cerrar la app), y un cleanup elimina registros de más de 7 días.

## Problema/Contexto
El Dashboard (SPEC 0006) muestra datos en tiempo real con un buffer en memoria de 100 puntos que se pierde al cerrar la app. El usuario quiere historial persistente para diagnosticar ("la presión bajó hace 30 min"), incluso sin internet.

## Reconciliación con el dominio actual (añadida en validación, 2026-07-04)
**Estado real verificado:**
- `package.json` de mobile tenía `sqlite3` (módulo **de Node.js**, NO funciona en React Native/dispositivo). Se sustituye por **`expo-sqlite`** (nativo de Expo SDK 49, funciona en Expo Go). `react-native-sqlite-storage` (que pedía la SPEC) se descarta (requiere native linking, rompe Expo Go). TypeORM se descarta (pesado en RN).
- No existe `storage.ts` ni `db/` en mobile — todo nuevo.
- El backend solo tiene `GET /api/sensors/:id/readings` (leer del dispositivo). **NO existe endpoint para recibir/almacenar lecturas** → el sync (RF3/RF4) no tiene destino.
- El Dashboard (0006) tiene `DashboardScreen` con `refresh()` que hace `setHistory(pushReading(...))` (buffer en memoria) — aquí se engancha la persistencia.

**Decisiones de alcance confirmadas (2026-07-04, recomendación del orquestador alineada con la prioridad del usuario: robustez + sencillez + ahorro):**
1. **Librería: `expo-sqlite`** (ya instalado por el orquestador). Wrapper fino + funciones puras; sin TypeORM. Se quita `sqlite3` del package.json.
2. **Sync backend DIFERIDO**: RF3 (sincronizar) y RF4 (synced/unsynced) se difieren a una SPEC futura porque requieren un endpoint de ingesta backend que no existe. 0007 = persistencia local + lectura offline + cleanup. NO scope creep.
3. **Retención: 7 días por timestamp** (cleanup borra registros con `timestamp` > 7 días, ejecutado al arrancar la app). Se ignora el "4320 registros @ 500ms" de la SPEC original por incoherente.
4. **Prioridad**: robustez + sencillez + documentación; tests ligeros (smoke + funciones puras). La lógica testeable (mapeo de filas, política de retención) va en funciones puras `lib/`, aislada del módulo nativo `expo-sqlite` (que se mockea en tests) — mismo patrón que 0006.

## Requisitos Funcionales (reencauzados)
- [x] RF1: Persistir cada lectura de sensor en SQLite (`did`, `value`, `unit`, `timestamp`).
- [x] RF2: Leer el historial reciente desde SQLite (para el gráfico offline), ordenado por timestamp.
- [x] RF3: Cleanup: eliminar registros con más de 7 días, ejecutado al iniciar la app.
- [ ] RF4 (DIFERIDO): sincronización con backend (synced/unsynced) — SPEC futura (requiere endpoint de ingesta backend; no existe aún).

## Criterios de Aceptación
- [x] CA1: `DashboardScreen` persiste cada lectura recibida en SQLite (vía el servicio de storage).
- [x] CA2: El historial puede leerse desde SQLite tras reiniciar la app (offline funciona) — el gráfico se alimenta del historial persistido.
- [x] CA3: El cleanup elimina registros >7 días y conserva los recientes (función pura de retención verificable + integración con la tabla).
- [x] CA4: La app no crashea si SQLite falla (errores de storage capturados; el dashboard sigue funcionando en memoria).
- [ ] CA5: (runtime, manual) sin impacto perceptible en el rendimiento de la UI — verificación manual del usuario en Expo (no automatizable).

## Restricciones Arquitectónicas
- SRP/Clean: `services/storage.ts` (wrapper `expo-sqlite`, abre/crea DB, ejecuta SQL), `db/schema.ts` (DDL de la tabla + versión), `lib/reading_retention.ts` (funciones puras: filtro de retención, mapeo fila↔DTO). El Dashboard llama al storage; los componentes de presentación no saben de SQLite.
- Robustez: toda operación de storage en try/catch → nunca crashea la UI (CA4); si la DB falla, el dashboard degrada a solo-memoria.
- Tipos: reutilizar `SensorReadingResponseDTO` (shared) para el valor; una fila persistida añade `timestamp` (y un `id` autoincremental). Definir `PersistedReading` si hace falta.
- Sin `any`; funciones ≤20 líneas; imports `@/`; JSDoc en cada pieza (documentación = prioridad del usuario).

## Esquema de datos (propuesto)
Tabla `sensor_readings`: `id INTEGER PRIMARY KEY AUTOINCREMENT`, `did TEXT`, `value REAL`, `unit TEXT`, `timestamp INTEGER` (epoch ms). Índice por `timestamp` para el cleanup y la lectura ordenada.

## Archivos Afectados
- `packages/mobile/package.json` — `sqlite3` → `expo-sqlite` (ya hecho por el orquestador)
- `packages/mobile/src/db/schema.ts` (new) — DDL + versión de esquema
- `packages/mobile/src/services/storage.ts` (new) — wrapper expo-sqlite: init, insertReading, getRecentReadings, deleteOlderThan
- `packages/mobile/src/lib/reading_retention.ts` (new) — funciones puras: `isExpired(ts, now, days)`, `rowToReading` / `readingToRow`
- `packages/mobile/src/screens/DashboardScreen.tsx` (modificar) — en `refresh()` persistir la lectura; al montar, cargar historial desde SQLite y correr cleanup
- (opcional) `packages/mobile/src/hooks/useSensorHistory.ts` — si conviene encapsular carga+persistencia (el Arquitecto decide; preferir sencillez)

## Tests Requeridos (ligeros — prioridad del usuario)
- `lib/reading_retention.ts`: funciones puras (isExpired en/ fuera de ventana; mapeo fila↔DTO) — sin mocks.
- `services/storage.ts`: smoke con `expo-sqlite` mockeado (init crea tabla; insert→getRecent devuelve lo insertado; deleteOlderThan filtra). Mock del módulo nativo.
- `DashboardScreen`: smoke — persiste al recibir lectura (spy sobre storage.insertReading), no crashea si storage lanza (CA4).
- Regresión: los tests mobile existentes (59) siguen verdes.

## Restricción de entorno
- Instalar deps con `corepack yarn install` desde PowerShell (`yarn` no está en PATH; ver QUICK_REFERENCE).

## Esfuerzo Estimado
- [X] S (con sync diferido)
- Wall-clock agentes esperado: ~40-70 min nominal; real probable ~10-20 min de agente activo (nota §4.1: ~3-5x menos).

## Retrospective — SPEC 0007

_(Última feature del backlog: la completa Fase 1, 7/7 SPECs. Retrospective ejecutada inline por el orquestador para conservar presupuesto de sesión, igual que Review; mismo alcance.)_

### Qué salió mal
- **1 test rojo** (`storage.test.ts`): la factory de `jest.mock('expo-sqlite', ...)` del diseño referenciaba variables de módulo (`execCalls`/`failNext`/`nextResult`) — jest hoistea `jest.mock` al top y **prohíbe referenciar variables fuera de scope salvo las prefijadas con `mock`**. Fix: renombrar a `mockExecCalls`/`mockFailNext`/`mockNextResult`. Fallo del mock prescrito por el Arquitecto, no del código de producción. Lección → QUICK_REFERENCE.
- **prompt-score 4.5/10**: la SPEC de backlog asumía `react-native-sqlite-storage`+TypeORM y tenía `sqlite3` (módulo de Node, inservible en RN) instalado; RF3 "sync" sin endpoint destino; RF2 con math incoherente. El Paso 1 lo cazó; se reencauzó (expo-sqlite, sync diferido, retención 7d). El usuario no respondió a la pregunta de alcance → se procedió con las recomendaciones (documentado), coherente con su patrón de delegar en criterio + prioridad robustez/ahorro.

### Qué salió bien
- **Contratos exactos + mock prescrito**: pese al 1 rojo (mecánico), Dev tuvo cero desviaciones y el diseño incluía el mock de expo-sqlite y el wiring de 4 líneas al Dashboard sin romper 0006.
- **Robustez (CA4) sólida**: toda IO de SQLite en `execAsync` que propaga; `useSensorHistory` degrada a `[]` si la DB falla; `persist` fire-and-forget que nunca lanza → la UI nunca crashea. Review inline lo verificó.
- **Coverage gate respetado**: el Arquitecto detectó el `coverageThreshold` 80% y prescribió testear `storage.ts` con mock (no solo las puras) → la suite pasó el gate.
- **Ahorro de consumo**: Review y Retrospective se hicieron inline (no como agentes Sonnet), a petición del usuario (preocupación por el límite de 5h).

### Precisión de estimación (6º datapoint)
- Estimado: S / ~40-70 min (o ~10-20 real) — Real: ~19 min de agentes activos (Architect ~8.5, Dev ~6.2, Docs ~3.3). Coherente con el patrón (estimado nominal ~3-4x por encima del agente-activo).

### Patrones para skill reutilizable
- `local-sqlite-persistence` (en SKILLS.md): `execAsync` (Promise sobre el callback API de expo-sqlite) + funciones puras de retención/mapeo aisladas del módulo nativo (testeables sin mock) + hook resiliente que degrada a memoria.

### Acción sobre CLAUDE.md / templates
- §4.1: 6º datapoint de wall-clock.
- QUICK_REFERENCE: regla de `jest.mock()` hoisting (solo variables `mock*` en la factory) + nota de que `coverageThreshold` obliga a cubrir wrappers de módulos nativos con mock.
- Hito: backlog vacío (7/7). Próximo trabajo = nuevas SPECs (ej. el sync backend diferido de RF4) o el `.git init` pendiente (ver cabecera CLAUDE.md).
