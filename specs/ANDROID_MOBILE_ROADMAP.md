# Ruta de trabajo — App Android standalone (portátil deja de ser necesario)

**Decisión (2026-07-12)**: el rendimiento del portátil en las pruebas reales fue malo. En vez de depender de él, extrapolamos todo lo ya construido a una app Android nativa (React Native/Expo) que corre entera en la tablet/smartphone — sin backend en otra máquina, consistente con la decisión ya tomada de "un solo dispositivo, nunca interconectados" (ver `project_single_device_architecture` en memoria).

**Ampliación (2026-07-21)**: el usuario confirmó que el alcance es más amplio que solo "sin portátil" — **el único producto es la app Android nativa, punto**. Corregido el mismo día tras confusión: esto NO congela el trabajo del dashboard web self-hosted (SPECs 0012-0021) como si fuera historia muerta — significa que ese trabajo (sistema de diseño Revlink, tokens, topnav, widgets de telemetría, vista avanzada, pantalla de ajustes/discovery) se **porta íntegro a `packages/mobile`**, no se sirve nunca más por navegador/LAN. Ver §"Fase 5 — Migración del sistema de diseño Revlink a mobile" abajo (nueva, añadida 2026-07-21) para el desglose SPEC a SPEC de ese porte — se ejecuta en paralelo/después de las Fases 2-3 ya descritas, reutilizando la misma lógica de dominio (`CodeDiscoveryService` etc.) que esas fases ya requerían on-device.

Este documento traza las fases. Cada fase es una SPEC independiente orquestable con `/orchestrate-feature`, siguiendo el mismo ciclo que el resto del proyecto. No es en sí una SPEC ejecutable — la primera SPEC real (0024) ya está en `specs/active/` (core headless completo, verificación con hardware pendiente).

## Lo que ya existe (verificado en el código, no supuesto)

`packages/mobile` (Expo 49 + React Native 0.72) **no es un scaffold vacío** — tiene una base real de SPECs 0002/0004/0007/0009, congelada desde el "Initial commit" del repo:

| Ya construido | Archivo | Estado |
|---|---|---|
| Escaneo/conexión BLE cruda | `src/services/ble_scanner.ts` | Real (`react-native-ble-plx`), pero solo hace scan+connect+discoverServices — **no habla ELM327/UDS** |
| Pantallas | `HomeScreen`, `DevicesScreen`, `DashboardScreen` + `RootNavigator` | Reales, con tests |
| Componentes de visualización | `Gauge`, `BooleanIndicator`, `LineChart`, `VehicleInfoCard`, `AlertBanner` | Reales, con tests |
| Visor 3D | `Vehicle3D.tsx` + `assets/models/seat_ibiza_fr.glb` | Real — **ya hay un GLB del Ibiza**, a diferencia del visor web (SPEC 0016) que sigue con placeholder |
| Persistencia local | `expo-sqlite`, `src/db/schema.ts` (tabla `sensor_readings`) | Real, SPEC 0007 |
| Cliente API | `src/services/device_api.ts`, `sensor_api.ts` | Reales, pero **hablan HTTP con un backend** (`axios` a `http://localhost:3000/...`) — este es el problema a resolver |
| Build Android | `eas.json` (perfil `development` con `developmentClient:true`, perfil `preview`/`production` con APK) | Configurado, no verificado que produzca un build funcional con módulos nativos enlazados |
| Permisos Android | `app.json` ya declara `BLUETOOTH_SCAN`/`BLUETOOTH_CONNECT`/`ACCESS_FINE_LOCATION` | Correcto |
| Branding | `app.json`: `name: "Coche"`, `package: "com.coche.obdscanner"` | **Desactualizado** — el rename a DeepDeepCar (2026-07-10) no tocó `packages/mobile/` |

`packages/backend/src` tiene TODA la lógica de protocolo real (SPECs 0003, 0011, 0004, 0017), y es **TypeScript puro sin imports de Node** (`fs`/`os`/`path`) salvo en dos sitios concretos — verificado con grep, no supuesto:

| Módulo | Reutilizable tal cual | Necesita adaptación |
|---|---|---|
| `elm327_codec.ts`, `elm327_errors.ts` | ✅ Sí | — |
| `elm327_device_connector.ts` (`Elm327DeviceConnector`) | ✅ Sí — depende de la interfaz `BleBytePipe`, no de noble directamente | — |
| `uds_handler.ts` (`UDSHandler`) | ✅ Sí | — |
| `obd_pid_scanner.ts`, `uds_did_scanner.ts` (scanners) | ✅ Sí | — |
| `odx_translator.ts` | ✅ Sí | — |
| `code_discovery_service.ts` (`CodeDiscoveryService`) | ✅ Sí | — |
| `noble_ble_byte_pipe.ts` (`NobleBleBytePipe`) | ❌ No — usa `@stoprocent/noble`, solo válido en Node | **Se sustituye** por un `ReactNativeBleBytePipe` nuevo sobre `react-native-ble-plx` (misma interfaz `BleBytePipe`) |
| `odx_formula_loader.ts` | ❌ No — usa `fs`/`path` para leer `odx_formulas.json` | Se sustituye por un `import`/`require` estático del JSON (Metro lo empaqueta igual que cualquier módulo) |
| `FileCodeCatalogRepository` | ❌ No — usa `fs` | Para el MVP del sprint: repo en memoria (`Map`). Persistencia SQLite real es fast-follow, no bloquea el sprint |

**Conclusión clave**: el trabajo real NO es "reescribir todo para Android" — es escribir **una pieza nueva** (`ReactNativeBleBytePipe`) y **recablear las pantallas existentes** para llamar a los servicios de dominio directamente en vez de hacer HTTP a un backend que ya no va a existir en este dispositivo.

## Fases

**Reestructurado 2026-07-21** tras confirmar que el alcance no es solo "quitar el backend/HTTP" — es portar íntegro el trabajo visual y funcional del track web (SPECs 0018-0021) a mobile. Las fases 2-4 de abajo fusionan lo que antes eran dos pasadas separadas (una funcional "cablear a UDSHandler real", otra visual "aplicar Revlink") en una sola, para no reconstruir cada pantalla dos veces.

### Fase 1 — Transporte BLE real en React Native (SPEC 0024, en `specs/active/`)
El equivalente móvil de la SPEC 0011 (spike de hardware). `ReactNativeBleBytePipe implements BleBytePipe` sobre `react-native-ble-plx`, `Elm327DeviceConnector`/`UDSHandler` funcionando sin cambios sobre ese pipe. **Estado: núcleo determinista completo (115/115 tests), build nativo local probado (debug + release), verificación con el Vgate real pendiente.** Pantalla de prueba (`DiagnosticProbeScreen`) ya existe para esa verificación.

### Fase 2 — Sistema de diseño Revlink + shell de navegación (nueva SPEC, mobile-equivalente de 0018)
Portar los tokens visuales (paleta, tipografía Orbitron/JetBrains Mono vía `expo-font`), la cabecera/topnav (adaptada a patrón de navegación nativo — probablemente un header custom de `@react-navigation`, no literalmente una topnav web), el hero de vehículo (rediseño de `VehicleInfoCard`) y las quick actions — conectadas a estado real (conexión BLE real, no simulada), igual que exigió la reconciliación de alcance de la SPEC 0018 original (nada de datos inventados: sensores sin DID real se muestran "Sin datos", no valores falsos).

### Fase 3 — Telemetría: grid ancable + vista avanzada (nueva SPEC, mobile-equivalente de 0019+0020, fusiona la antigua "Fase 3" funcional)
Grid de hasta 3 widgets ancables en Home (line/gauge/boolean, reutilizando `Gauge.tsx`/`LineChart.tsx`/`BooleanIndicator.tsx` ya existentes pero con el skin Revlink) + pantalla de telemetría avanzada (lista completa, filtro por categoría, modal de gráfica ampliada) — todo leído en vivo vía `UDSHandler.readDataByIdentifier()` + traductor ODX directo en el dispositivo, sin HTTP (`sensor_api.ts`/`device_api.ts` dejan de existir o se convierten en wrappers locales). Persistencia de anclaje: `AsyncStorage`/SQLite en vez del `localStorage` del diseño web.

### Fase 4 — Pantalla de Ajustes / descubrimiento de PIDs-DIDs on-device (nueva SPEC, mobile-equivalente de 0021, fusiona la antigua "Fase 2")
`CodeDiscoveryService` (reutilizado tal cual, mismo patrón de copia que SPEC 0024) cableado directamente — sin HTTP, sin polling: la pantalla llama a `discover()` en el propio dispositivo vía un hook (patrón `useConnection`/`useAutoRefresh` ya existente) y pinta el progreso en vivo. Visualmente, el equivalente móvil de la pantalla `#ajustes` del diseño Revlink (chips/lista de resultados, no la simulación `Math.random()` del export original).

### Fase 5 — Build instalable + pulido (antigua "Fase 4") — **CERRADA (2026-07-22, SPEC 0030)**
Build nativo ya probado localmente (`expo prebuild` + `gradlew assembleDebug`/`assembleRelease`, ambos verdes). Branding corregido (`app.json`: DeepDeepCar / `com.deepdeepcar.obdscanner`). Los dos pendientes (icono, firma) se resolvieron por decisión consciente del usuario, no por cambio de código:
- **Icono**: el asset (`packages/mobile/assets/icons/icon.png`) tiene la transparencia horneada como píxeles opacos en vez de alfa real (patrón de cuadros), pero verificado visualmente por el usuario en el launcher real — el defecto no es perceptible en la práctica (el adaptive-icon lo recorta sin mostrar el checkerboard). Sin PNG fuente con alfa real disponible, se decide **no tocar el asset**; queda como mejora cosmética diferida sin fecha, no como pendiente bloqueante.
- **Firma**: se decide **quedarse con firma de debug indefinidamente** (`signingConfigs.debug`, sideload personal) — decisión consciente, no gap. Si la distribución alguna vez va más allá de sideload personal (Play Store, terceros), esto se reabre como SPEC nueva para generar keystore de release real.

## Objetivo del "sprint" (criterio de aceptación del conjunto)
El usuario debe poder instalar el APK en su teléfono y tener **la experiencia Revlink completa** — no solo conectividad cruda: shell de navegación con el diseño real, Home con hero + widgets de telemetría ancables mostrando lecturas reales del Vgate, pantalla de telemetría avanzada con filtro y gráfica ampliada, y pantalla de Ajustes que dispara un descubrimiento de PIDs/DIDs real contra la centralita — todo sin portátil, sin backend externo, sin HTTP. Fase 1 sigue siendo la de mayor riesgo técnico (hardware real); Fases 2-4 son principalmente UI + recableado sobre lógica de dominio ya existente y testeada.

## Riesgos conocidos de entrada
- `react-native-ble-plx` en Android tiene un modelo de permisos más estricto que noble en Windows (runtime permissions, distinto según versión de Android) — puede necesitar iteración en la Fase 1 igual que el spike del portátil la necesitó.
- ~~Build nativo (Fase 4) no se ha verificado nunca en este proyecto...~~ **Resuelto (2026-07-21)**: `expo prebuild --platform android` + `./gradlew assembleDebug` corridos localmente (Android Studio SDK ya instalado por el usuario, sin necesidad de EAS) — build exitoso en 11m17s, `react-native-ble-plx:assembleDebug` enlaza sin fricción, APK debug generado en `packages/mobile/android/app/build/outputs/apk/debug/app-debug.apk` (62MB). El directorio `android/` es generado (`expo prebuild`), gitignored, no se commitea — se regenera on-demand. Pendiente aún: instalar el APK en un dispositivo real y validar RF7 (SPEC 0024) con el Vgate.
- El `BleBytePipe` de noble usa buffers/Node `Buffer` — React Native tiene su propio polyfill de `Buffer`, generalmente compatible, pero es el primer punto a validar en la Fase 1.
