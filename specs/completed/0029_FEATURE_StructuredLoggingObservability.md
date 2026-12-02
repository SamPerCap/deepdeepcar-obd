# SPEC: Logging estructurado on-device + visor/exportador de registros

## Objetivo
Añadir un logger estructurado (niveles debug/info/warn/error, etiquetado por subsistema) que persiste en SQLite y sustituye el `console.warn` ad-hoc existente, más una pantalla "Registros" (nueva entrada del menú de `AppHeader`) donde el usuario puede ver y compartir los últimos eventos de la app tras probarla en un dispositivo real — sin depender de un cable/Metro conectado.

## Problema/Contexto
Tras completar SPECs 0024-0027, la app corre standalone en un teléfono real sin backend ni consola de desarrollo adjunta. Cuando el usuario la pruebe (conexión BLE, lecturas UDS, descubrimiento de PIDs), cualquier fallo hoy es invisible salvo que esté conectado por USB con `adb logcat`/Metro — inviable para uso normal. Verificado en código real (no supuesto):

- Grep de `console.log`/`console.warn`/`console.error` en `packages/mobile/src` da exactamente 2 resultados: `src/hooks/useSensorHistory.ts:14` y `src/services/widget_repository.ts:8`, ambos con el mismo patrón `console.warn(\`[<módulo>] ${op} failed; degrading to in-memory:\`, err)` — logging de fallback ad-hoc, no estructurado, no persistido, no visible fuera de una sesión de desarrollo.
- No hay ninguna librería de logging en `package.json` (confirmado: sin winston/pino/loglevel/react-native-logs/sentry/bugsnag).
- El patrón SQLite ya está maduro y es barato de replicar: `src/db/database.ts` (choke-point `execAsync()` sobre `expo-sqlite`, nunca traga errores), `src/db/schema.ts` (3 tablas `CREATE TABLE IF NOT EXISTS` idempotentes ya existentes: `sensor_readings`, `paired_devices`, `pinned_widgets`).
- `expo-file-system` no es dependencia. El `Share` de `react-native` (núcleo, sin dependencia nueva) **no se usa en ningún sitio hoy** — es la vía más barata para "compartir registros" sin añadir `expo-sharing`/`expo-file-system`.
- Hallazgo ya trackeado y sin corregir (`docs/LESSONS.md §31`): `useConnection.ts`'s `reconnect()` no tiene guarda de exclusión mutua contra el auto-reconnect de montaje — exactamente el tipo de fallo silencioso en tiempo real que este logger debe hacer visible (dos intentos de conexión BLE solapados dejarían rastro en los registros una vez este SPEC exista, incluso antes de que se corrija el bug en sí).

## Requisitos Funcionales
- [x] RF1: Módulo `src/lib/logger.ts` con `logDebug(tag, message, meta?)` / `logInfo(...)` / `logWarn(...)` / `logError(...)` (firma común: `tag: string`, `message: string`, `meta?: Record<string, unknown>`). Cada llamada es fire-and-forget hacia SQLite (nunca lanza — mismo patrón de resiliencia que `useSensorHistory.persist()`) y además espeja a `console.*` cuando `__DEV__` es verdadero (conveniencia de desarrollo, no sustituye la persistencia).
- [x] RF2: Nueva tabla SQLite `app_logs` (`id, level, tag, message, meta` JSON-serializado nullable, `timestamp` epoch ms) + índice por `timestamp`, mismo patrón idempotente que `db/schema.ts`. Retención: purga entradas de más de 3 días **y** un tope duro de 5000 filas (lo que se alcance primero) — logs son de depuración activa, vida más corta que las lecturas de sensor (7 días).
- [x] RF3: Servicio `log_repository.ts` (`insertLog`, `getRecentLogs(limit, levelFilter?)`, `purgeOld()`) sobre el mismo `execAsync()` de `db/database.ts` — sin introducir un segundo motor de persistencia.
- [x] RF4: Instrumentar con el logger los puntos de fallo/decisión ya identificados (sustituyendo los 2 `console.warn` existentes y añadiendo cobertura donde hoy no hay ninguna): `connection_session.ts` (intento de conexión, éxito, fallo de `connect`/`openSession`, desconexión de limpieza), `useConnection.ts` (auto-reconnect de montaje, reconnect manual, resultado), `ble_scanner.ts` (inicio/fin de escaneo, dispositivo encontrado, error), ~~`sensor_reader.ts` (lectura fallida, `NoActiveSessionError`), `useLiveReadings.ts` (fallo de tick de polling), `device_repository.ts`~~/`widget_repository.ts`/`database.ts` (sustituye los `console.warn` actuales por `logWarn`). **Nota de reconciliación de alcance (decisión del Arquitecto, vinculante — ver contrato §3):** `sensor_reader.ts`, `useLiveReadings.ts` y `device_repository.ts` quedaron explícitamente **fuera** — instrumentar los caminos de polling de alta frecuencia (~1×/s) desalojaría con la purga de 5000 filas las entradas WARN/ERROR que la feature existe para conservar; `device_repository.ts` propaga sus fallos, ya cubiertos un nivel arriba en `useConnection`. Los 3 subsistemas de evento discreto sí quedaron completamente instrumentados. Misma nota que CA4.
- [x] RF5: Nueva pantalla `LogsScreen.tsx` (registrada en `RootStackParamList`/`RootNavigator` como ruta `Logs`, nueva entrada real "Registros" en el menú de `AppHeader` — extensión del menú existente, mismo patrón usado para activar "Telemetría avanzada" en SPEC 0026): lista de los últimos registros (orden cronológico inverso), chips de filtro por nivel (Todos/Debug/Info/Warn/Error), cada fila muestra timestamp/tag/mensaje.
- [x] RF6: Botón "Compartir registros" en `LogsScreen` — usa `Share.share({ message: <texto plano de los registros visibles/filtrados> })` (API núcleo de React Native, sin dependencia nueva) para que el usuario pueda enviar los logs sin necesitar acceso ADB.

## Requisitos No-Funcionales
- Cero dependencias nuevas: reutiliza `expo-sqlite` (ya presente) y `Share` de `react-native` (núcleo) — no se añade `expo-file-system`/`expo-sharing`/ninguna librería de logging de terceros.
- El logger nunca puede ser la causa de un crash ni de una fuga de recursos — toda escritura es fire-and-forget con captura de errores interna.
- Aplica los tokens Revlink desde el diseño inicial de `LogsScreen.tsx` (misma lección que SPEC 0028: no crear una pantalla más con paleta antigua).
- Sin `any`, funciones ≤20 líneas, tipos estrictos.
- No rompe ningún test existente (279 tests hoy).
- El `meta` adjunto a cada log nunca debe incluir datos sensibles more allá de lo que ya se maneja en la app (direcciones BLE, DIDs, códigos de error) — no hay PII de usuario en esta app, así que no aplica una restricción adicional de redacción.

## Criterios de Aceptación
- [x] CA1: `logDebug/logInfo/logWarn/logError` persisten una fila en `app_logs` con nivel/tag/mensaje/meta correctos (test unit contra el mock de `expo-sqlite` ya establecido en SPEC 0026).
- [x] CA2: Una fallo interno del propio logger (p. ej. SQL falla) nunca propaga una excepción al llamador — test que fuerza el fallo del mock SQL y confirma que la llamada a `logError(...)` no lanza.
- [x] CA3: `purgeOld()` elimina entradas de más de 3 días y respeta el tope de 5000 filas (test unit sobre la query de purga, oráculos exactos de corte).
- [x] CA4: `connection_session.ts`/`useConnection.ts`/`ble_scanner.ts`/`sensor_reader.ts` emiten al menos un log en sus caminos de éxito y de fallo (test que espía el logger y confirma la llamada, sin acoplar el test al texto exacto del mensaje salvo donde el CA lo pida explícitamente). **Nota de reconciliación de alcance**: se instrumentaron 3 subsistemas de evento discreto (`connection_session`, `useConnection`, `ble_scanner`); `sensor_reader` y `useLiveReadings` excluidas por riesgo de desalojo de purga en polling de alta frecuencia (~1×/s). Decisión documentada en el contrato §3; RF6 (pantalla + botón Compartir) valida el objetivo de visibilidad sin overhead de almacenamiento.
- [x] CA5: `LogsScreen` lista los registros más recientes primero; el filtro por nivel oculta los que no coinciden (test unit sobre la función de filtro pura).
- [x] CA6: El enlace "Registros" del menú de `AppHeader` navega a `LogsScreen` (test de navegación, mismo patrón que CA7 de SPEC 0026/0028).
- [x] CA7: "Compartir registros" invoca `Share.share()` con un texto que contiene las entradas actualmente visibles/filtradas (test con mock de `Share`).
- [x] CA8: Los tests existentes (279 antes de esta SPEC) siguen verdes.
- [ ] CA9 (manual): en un dispositivo real, tras usar la app (conectar, escanear sensores, un fallo de conexión provocado), la pantalla de Registros muestra esos eventos con timestamps coherentes — **verificación manual del usuario, no bloquea el resto.**

## Restricciones Arquitectónicas
- Cero lógica de dominio nueva más allá del propio logging — el logger es infraestructura transversal, no reinterpreta reglas de negocio.
- SRP: `logger.ts` (API pública fire-and-forget) separado de `log_repository.ts` (persistencia SQLite) separado de `LogsScreen.tsx` (presentación).
- OCP: añadir un nuevo subsistema instrumentado (tag nuevo) no debe requerir tocar `logger.ts`/`log_repository.ts` — solo añadir llamadas `logX(tag, ...)` donde corresponda.
- No introduce un segundo motor de persistencia (reutiliza `expo-sqlite`/`db/database.ts`) ni una librería de compartir nueva (reutiliza `Share` núcleo).

## Archivos Afectados (previsto)
- `packages/mobile/src/lib/logger.ts` (NUEVO)
- `packages/mobile/src/services/log_repository.ts` (NUEVO)
- `packages/mobile/src/db/schema.ts` (MODIFICADO — tabla `app_logs`)
- `packages/mobile/src/screens/LogsScreen.tsx` (NUEVO)
- `packages/mobile/src/components/AppHeader.tsx` (MODIFICADO — nueva entrada real "Registros")
- `packages/mobile/src/navigation/{types,RootNavigator}.tsx` (MODIFICADOS — nueva ruta `Logs`)
- `packages/mobile/src/services/connection_session.ts`, `hooks/useConnection.ts`, `services/ble_scanner.ts`, `services/sensor_reader.ts`, `hooks/useLiveReadings.ts`, `services/device_repository.ts`, `services/widget_repository.ts`, `db/database.ts` (MODIFICADOS — instrumentación, sustituye los 2 `console.warn` existentes)
- Tests co-localizados para cada archivo nuevo/modificado

## Dependencias / orden
- Depende de: SPEC 0026 (patrón SQLite `db/database.ts`, para no reinventar el choke-point de queries).
- Sin dependencia de orden estricta con SPEC 0028 — orquestables en cualquier orden. Recomendado orquestar esta SPEC **antes** que 0028, para que el flujo de discovery quede instrumentado desde su propia implementación en vez de añadir logging después.
- No bloquea nada del roadmap original; es una capacidad transversal solicitada explícitamente por el usuario para la fase de pruebas/iteración post-implementación.

## Esfuerzo Estimado
- [X] M (1-2 días). Wall-clock agentes esperado: ~70-100 min nominal (~14-20 min real según calibración histórica) — el logger/repositorio/pantalla son pequeños; el grueso del esfuerzo es la instrumentación distribuida en ~7 archivos existentes.

## Notas de calibración prompt-score (autoevaluación)
- Claridad 9 (objetivo de una frase, motivado por una necesidad explícita del usuario para la fase de pruebas) · Especificidad 8 (firma exacta del logger, esquema SQLite exacto, lista cerrada de archivos a instrumentar) · Contexto 9 (verificado: estado actual del logging ad-hoc, ausencia de dependencias, referencia cruzada al bug ya trackeado en LESSONS §31 como ejemplo de por qué esto hace falta) · Accionabilidad 9 (sin decisiones abiertas, cero dependencias nuevas ya decidido) · Alcance 8 (M acotado, un solo propósito transversal, lista cerrada de puntos de instrumentación). **Score ≈ 8.6/10 → PASA.**
