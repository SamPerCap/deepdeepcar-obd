# SPEC: Pantalla de Ajustes on-device — descubrimiento de PIDs/DIDs (Fase 4)

## Objetivo
Activar el enlace "Ajustes" del menú de `AppHeader` (placeholder desde SPEC 0025) con una pantalla real que dispara un descubrimiento de PIDs/DIDs contra la centralita conectada, ejecutado enteramente on-device — sin HTTP, sin polling a un backend — reutilizando `CodeDiscoveryService` (ya real y probado en `packages/backend/src`) y la sesión BLE+UDS unificada de la SPEC 0026.

## Problema/Contexto
El roadmap (`specs/ANDROID_MOBILE_ROADMAP.md`, Fase 4) señala esta pantalla como el último tramo funcional del "sprint": home con telemetría viva (SPEC 0026) + vista avanzada (SPEC 0026) + Ajustes con discovery real. Verificado en código real (no supuesto):

- `packages/backend/src/application/services/code_discovery_service.ts` (98 líneas): `CodeDiscoveryService` (`@injectable()`), inyecta `IObdPidScanner`, `IUdsDidScanner`, `ICodeCatalogRepository` (DIP puro, sin conocimiento de HTTP). API pública: `async discover(input: DiscoverInput): Promise<DiscoveryReport>` donde `DiscoverInput = { vehicleId: string; ecuAddress?: string (default '7E0'); options?: Partial<DiscoveryOptions>; onProgress?: (p: DidScanProgress) => void }`. Escaneo PID opcional → escaneo de rango DID vía `didScanner.scanRange(start, end, {delayMs, ecuAddress, signal, onProgress})` → fusiona con catálogo persistido previo (prioridad de estado: `SUPPORTED`>`LOCKED`>`NEGATIVE`>`NOT_SUPPORTED`>`INCONCLUSIVE`, nunca degrada) → persiste vía `repository.save(report)` → devuelve `DiscoveryReport`.
- **No portado aún**: grep de `CodeDiscoveryService` bajo `packages/mobile/src` no da resultados — solo existe en `packages/backend/src`.
- `specs/completed/0021_FEATURE_RevlinkPidDiscoverySettings_ScanUI.md` (precedente web): botón "Iniciar descubrimiento" → progreso agregado (scanned/total/found, no TX/RX por frame) → tabla de resultados (código, nombre si hay DID conocido, chip de estado) → botón "Copiar lista (JSON)".
- `packages/mobile/src/screens/DiagnosticProbeScreen.tsx` y `packages/mobile/src/services/connection_session.ts` (SPEC 0026): `establishSession(address, factory?)` ya envuelve connect+openSession con limpieza ante fallo parcial (desconecta si `openSession` falla tras un `connect` exitoso) — un Settings screen debe reutilizar esta función, no duplicar el try/finally manual de `DiagnosticProbeScreen`.
- `packages/mobile/src/components/AppHeader.tsx`: `HEADER_MENU_ITEMS` incluye `{ key: 'Settings', label: 'Ajustes', placeholder: true }` (línea 36), fila con `testID="header-menu-item-Settings"` y nota "Próximamente" (`testID="header-menu-item-Settings-note"`, líneas 86-90). `onNavigate('Settings')` es hoy un no-op documentado.
- `RootStackParamList` (types.ts) registra hoy `Home, Dashboard, Devices, Diagnostic, TelemetryAdvanced` — no existe ruta `Settings`.

## Reconciliación de alcance
- **Escáneres (`IObdPidScanner`/`IUdsDidScanner`)**: el Arquitecto debe verificar su portabilidad con el mismo método que la SPEC 0026 aplicó a la cadena ODX (grep de imports `fs`/`path`/`os` en `packages/backend/src/infrastructure/obd_pid_scanner.ts` y `uds_did_scanner.ts`) antes de asumir que son copiables verbatim. Si dependen de la interfaz `UDSHandler`/`IDeviceConnector` ya portada (SPEC 0024), deberían serlo sin cambios — pero se confirma, no se supone.
- **Persistencia del catálogo descubierto**: el roadmap original (2026-07-12) proponía un `ICodeCatalogRepository` en memoria (`Map`) como MVP de sprint, con SQLite como fast-follow. Dado que SPEC 0026 ya estableció un patrón SQLite maduro y barato de replicar (`db/database.ts`, tablas `paired_devices`/`pinned_widgets`), esta SPEC **actualiza esa decisión**: persiste el catálogo descubierto en una tabla SQLite nueva (`discovered_codes`) desde el principio — no en memoria — para que sobreviva a un reinicio de la app (el propósito de la pantalla es precisamente "recordar qué soporta este vehículo").
- **Sin re-escaneo automático**: el descubrimiento es una acción explícita del usuario (botón), nunca se dispara solo. Coherente con el resto de la app (nada se hace sin acción explícita salvo el auto-reconnect ya existente).

## Requisitos Funcionales
- [x] RF1: Portar `CodeDiscoveryService` (y sus interfaces `IObdPidScanner`/`IUdsDidScanner`/`ICodeCatalogRepository`, más las implementaciones reales de los dos scanners) a `packages/mobile/src/`, verificando primero portabilidad (sin `fs`/`node`-only) igual que se hizo con la cadena ODX en SPEC 0026.
- [x] RF2: Nuevo repositorio `discovery_repository.ts` (implementa `ICodeCatalogRepository`) sobre SQLite (`expo-sqlite`, mismo patrón `execAsync`/`db/database.ts` de SPEC 0026) con tabla `discovered_codes` (code, name nullable, status, last_seen_at) — reemplaza la propuesta original de repo en memoria.
- [x] RF3: Nueva pantalla `SettingsScreen.tsx` (registrada en `RootStackParamList`/`RootNavigator` como ruta `Settings`), activando el enlace "Ajustes" del menú de `AppHeader` (retira `placeholder: true` de esa entrada).
- [x] RF4: Botón "Iniciar descubrimiento" que, usando la sesión activa (`activeSession`/`connection_session.ts`, o estableciendo una nueva vía `establishSession` si no hay ninguna viva), invoca `CodeDiscoveryService.discover()` con `onProgress` cableado a estado de React (scanned/total/found en vivo, sin HTTP/polling — callback directo, ventaja real de estar on-device).
- [x] RF5: Barra/indicador de progreso en vivo durante el escaneo (scanned/total), deshabilitando el botón mientras `running` es verdadero; si no hay dispositivo conectado, el botón está deshabilitado con nota explicativa ("Conecta un dispositivo primero").
- [x] RF6: Lista de resultados tras el descubrimiento (o cargada desde `discovery_repository` si ya hay un catálogo persistido de una sesión anterior): código, nombre si es un DID conocido (cruce con el catálogo de sensores existente `sensor_catalog.ts` cuando el code coincide), chip de estado (`SUPPORTED`/`LOCKED`/`NEGATIVE`/`NOT_SUPPORTED`/`INCONCLUSIVE`).
- [x] RF7: Botón "Copiar lista (JSON)" — usa el `Clipboard` de React Native/Expo para copiar el reporte serializado (mismo propósito que el botón equivalente web de SPEC 0021).

## Requisitos No-Funcionales
- Cero HTTP: `discover()` se invoca directamente sobre la sesión BLE+UDS local, sin `fetch`/`axios`.
- Reutiliza `establishSession`/`activeSession` (SPEC 0026) — prohibido duplicar el ciclo connect→openSession→closeSession→disconnect manualmente (ya existe ese helper).
- Aplica los tokens Revlink (`theme/tokens.ts`) desde el diseño inicial de `SettingsScreen.tsx` — no se escribe una pantalla más con paleta antigua que luego haya que retemar (lección de SPEC 0027).
- Sin `any`, funciones ≤20 líneas, tipos estrictos.
- No rompe ningún test existente (279 tests hoy, SPECs 0002-0027).

## Criterios de Aceptación
- [x] CA1: `CodeDiscoveryService` portado ejecuta un `discover()` con scanners/repositorio mockeados (patrón de mocks ya establecido en `packages/backend`) y devuelve un `DiscoveryReport` con la fusión de estados esperada (test unit, oráculos verificables contra el propio código fuente portado).
- [x] CA2: `discovery_repository.ts` persiste y relee el catálogo (round-trip SQLite), sobreviviendo un remount de la pantalla.
- [x] CA3: Pulsar "Iniciar descubrimiento" invoca `discover()` con la sesión activa real (test con mock de `connection_session`), actualiza el progreso en pantalla en cada callback `onProgress`, y deshabilita el botón mientras corre.
- [x] CA4: Sin sesión activa, el botón está deshabilitado con el texto explicativo — no se intenta `discover()` sin conexión.
- [x] CA5: Los resultados muestran el chip de estado correcto por código, con el nombre del sensor cuando el code coincide con `SENSOR_CATALOG`.
- [x] CA6: "Copiar lista (JSON)" copia el reporte serializado al portapapeles (test con mock de `Clipboard`).
- [x] CA7: El enlace "Ajustes" del menú ya no muestra "Próximamente" y navega a `SettingsScreen` (test de navegación, mismo patrón que CA7 de SPEC 0025/0026 para "Telemetría avanzada").
- [x] CA8: Los tests existentes (279 antes de esta SPEC) siguen verdes.
- [ ] CA9 (manual, hardware): con el Vgate real, el descubrimiento encuentra códigos reales de la centralita — verificación manual del usuario, no bloquea el resto.

## Restricciones Arquitectónicas
- Cero lógica de dominio nueva: `CodeDiscoveryService` y los scanners se portan, no se reescriben; la pantalla es orquestación de presentación pura sobre ellos.
- SRP: `discovery_repository.ts` (persistencia) separado de la pantalla (presentación) separado del servicio portado (dominio) — mismo desglose que el resto de `packages/mobile/src`.
- No se toca `packages/backend/src` (se lee/copia, no se modifica in situ), ni `packages/backend/public` (referencia web congelada).

## Archivos Afectados (previsto)
- `packages/mobile/src/application/services/code_discovery_service.ts` (NUEVO, portado)
- `packages/mobile/src/core/interfaces/{obd_pid_scanner,uds_did_scanner,code_catalog_repository}.ts` (NUEVOS, portados)
- `packages/mobile/src/infrastructure/{obd_pid_scanner,uds_did_scanner}.ts` (NUEVOS, portados — sujeto a verificación de portabilidad por el Arquitecto)
- `packages/mobile/src/services/discovery_repository.ts` (NUEVO)
- `packages/mobile/src/db/schema.ts` (MODIFICADO — tabla `discovered_codes`)
- `packages/mobile/src/screens/SettingsScreen.tsx` (NUEVO)
- `packages/mobile/src/components/AppHeader.tsx` (MODIFICADO — activa el enlace "Ajustes")
- `packages/mobile/src/navigation/{types,RootNavigator}.tsx` (MODIFICADOS — nueva ruta `Settings`)
- Tests co-localizados para cada archivo nuevo/modificado

## Dependencias / orden
- Depende de: SPEC 0024 (transporte BLE/UDS), SPEC 0026 (`connection_session.ts`/`activeSession`, patrón SQLite `db/database.ts`), SPEC 0025 (menú de `AppHeader`, tokens).
- Sin dependencia de orden estricta con SPEC 0029 (logging) — pueden orquestarse en cualquier orden; si 0029 aterriza primero, esta SPEC debería instrumentar el flujo de discovery con el logger ya existente (RF adicional trivial en ese caso).
- Cierra el alcance funcional del roadmap original ("Objetivo del sprint" en `ANDROID_MOBILE_ROADMAP.md`) — tras esta SPEC, Fase 5 es solo empaquetado/pulido.

## Esfuerzo Estimado
- [X] M (1-2 días). Wall-clock agentes esperado: ~80-110 min nominal (~16-22 min real según calibración histórica) — el riesgo principal es la verificación de portabilidad de los scanners (puede requerir adaptación, igual que `odx_formula_loader.ts` en SPEC 0026), el resto es UI + recableado sobre lógica ya probada.

## Notas de calibración prompt-score (autoevaluación)
- Claridad 9 (objetivo de una frase, cierra explícitamente el roadmap original) · Especificidad 8 (API exacta de `CodeDiscoveryService` citada, tabla SQLite nombrada, archivos exactos) · Contexto 9 (verificado en código real: existencia/ausencia de puertos previos, estado exacto del placeholder de menú) · Accionabilidad 8 (un punto de incertidumbre explícito y acotado: portabilidad de los scanners, con método de verificación ya indicado) · Alcance 8 (M acotado, un solo propósito, decisión de persistencia ya tomada en vez de dejarla abierta). **Score ≈ 8.4/10 → PASA.**

## Retrospective
_(Completada por Agente Retrospective post-implementación)_

**Secuencia**: Architect (Opus, verificó portabilidad real de los scanners por grep de imports node-only, igual método que SPEC 0026) → orquestador instaló `expo-clipboard@~4.3.1` proactivamente tras verificar alcanzabilidad del registro npm → Tests (Sonnet) + Dev (Opus) en paralelo contra el contrato persistido → Review (Sonnet) → Docs (Haiku) → Retrospective (Sonnet).

### Qué salió bien
- **Corte de sesión con DOS agentes a la vez, recuperado sin fricción**: Tests y Dev golpearon el límite de sesión casi simultáneamente, en el mismo punto del plan (justo antes de `SettingsScreen`/`AppHeader`/navegación). El orquestador aplicó el protocolo ya establecido — verificar hora de reset con `date`, inspeccionar disco con `git status` antes de relanzar, y usar `SendMessage` para resumir a los mismos agentes en vez de lanzarlos desde cero — con éxito en los dos a la vez. Primera confirmación documentada con dos agentes cortados simultáneamente. Ver `docs/LESSONS.md §35`.
- Review encontró y corrigió por su cuenta una fuga de estado post-unmount en `SettingsScreen.tsx` (guardia `isMountedRef`), y correctamente no "corrigió" la ausencia de transacción SQL explícita en `saveDiscoveryReport` por ser una decisión ya tomada por el contrato del Arquitecto, no un bug de Dev.
- Docs marcó RF/CA con evidencia y dejó CA9 (hardware real) sin marcar, sin fabricar verificación (regla de `docs/LESSONS.md §32` respetada).

### Qué salió mal
- **El contrato del Arquitecto no anticipó que extender `initConnectionTables()` con 2 DDL nuevas rompería un test preexistente de SPEC 0026** (`database.test.ts`, aserción rígida `toHaveLength(3)` sobre el nº de llamadas DDL). Ni el contrato ni el plan de ficheros de Tests/Dev listaban ese test como afectado. La suite dio 309/310 tras la integración; el orquestador diagnosticó y corrigió el test en ~5 min. Nueva regla viva: el Arquitecto debe grepear tests preexistentes que ejerciten cualquier función/módulo compartido que el contrato modifique. Ver `docs/LESSONS.md §35` y `CLAUDE.md §4.2` (bullet nuevo de Arquitecto).
- `docs/PROJECT_METADATA.json` sigue con metadata de proyecto desactualizada (`name: "Coche"`, `updated: 2026-07-08`, previo al rename a DeepDeepCar) — fuera del alcance del checklist de Docs para esta SPEC, queda señalado como deuda pendiente.

### Verificación
- **Mobile tests**: 310/310 tras corregir `database.test.ts`.
- **RF/CA**: RF1-RF7 `[x]`, CA1-CA8 `[x]`, CA9 `[ ]` con nota de verificación manual del usuario (hardware real).
- Detalle completo: `docs/RETROSPECTIVE.md` (Feature 0028).
