# Auditoría DeepDeepCar — 2026-11-29

Commit `14d6ad5`. Solo lectura, sin cambios. Dos auditorías independientes (UI/UX y código) consolidadas; los hallazgos P0 se han comprobado en el código. Rutas relativas a `packages/mobile/src/`.

**Veredicto:** el motor es sólido (codec ELM327 probado con property tests, solo lectura garantizada en código, física de consumo y estadística de deriva correctas, buen desmontaje de timers). El producto no: la app se comporta como una herramienta de ingeniero con piel de app de consumo. Hay tres bloques de riesgo real: (1) la conexión es frágil fuera del Ibiza y ante cortes BLE, (2) Home muestra información falsa, (3) el logger castiga el rendimiento.

Tests: 1043/1043 en verde, cobertura de líneas 88 %, ramas 78,8 % (por debajo del umbral del 80 %: `jest --coverage` falla hoy).

---

## 1. Lo que está bien (no tocar)

- Codec ELM327 puro: ISO-TP, `SEARCHING…`/`BUS INIT`, bytes basura (`infrastructure/ble/elm327_codec.ts`).
- Reintentos distinguen transitorio de definitivo y drenan respuestas tardías (`elm327_device_connector.ts:30-34,94`).
- Solo lectura en código: `READ_ONLY_MODES` (`application/services/dtc_service.ts:45-49`); ningún camino envía 04/14/2E/31/27.
- Speed-density físicamente correcto; integración que descarta huecos > 10 s.
- Deriva: mediana/MAD + CUSUM estándar con `simple-statistics`.
- Autodescubrimiento GATT, anonimización de VIN/MAC, simulador con 6 escenarios.
- UI: tokens de color casi universales, permisos BLE resueltos como acciones, etiquetas de gravedad de DTC en español claro, descargos honestos.

---

## 2. P0 — riesgo en uso real o confunde a la mayoría

### Conectividad

| # | Problema | Evidencia | Arreglo | Tamaño |
|---|---|---|---|---|
| C1 | **Conectar exige que la ECU acepte la sesión UDS extendida (10 03).** Si la rechaza (coches no VAG, gateways), la app desconecta y no deja ni leer el modo 01. Tampoco envía TesterPresent: la ECU vuelve a sesión por defecto a los ~5 s y la app cree que sigue abierta. | `services/connection_session.ts:30`, `infrastructure/uds_handler.ts:48-53` | Conectar solo con ELM327 + OBD. Abrir UDS bajo demanda, solo para DIDs, con TesterPresent; si falla, seguir en modo OBD. | S |
| C2 | **Un corte BLE no se detecta.** El pipe solo baja una bandera; la petición en vuelo espera 3 s; el store sigue en «conectado»; no hay reconexión automática. Resultado: la app parece conectada y llena el log de errores. | `infrastructure/ble/react_native_ble_byte_pipe.ts:113-115`, `hooks/useConnection.ts:80-86` | Evento `onDisconnected` en `BleBytePipe` → rechazar la operación en curso, limpiar sesión, estado «desconectado» y reconexión con backoff. | M |
| C3 | **Varios `BleManager` a la vez** (uno por conexión y otro en el escáner) y una pantalla de diagnóstico que monta su propia conexión fuera del mutex. ble-plx desaconseja más de uno. | `infrastructure/ble/vgate_stack.ts:39`, `services/ble_scanner.ts:55`, `screens/DiagnosticProbeScreen.tsx:33-48` | Un único `BleManager` compartido; quitar `DiagnosticProbeScreen` de la build de release o pasarla por `withTransport`. | S |

### Rendimiento y datos

| # | Problema | Evidencia | Arreglo | Tamaño |
|---|---|---|---|---|
| R1 | **Cada línea de log ejecuta ~12 transacciones SQLite** (recrea las tablas antes de cada INSERT) y en release se registra cada petición ELM327: ≥8 logs/s ≈ 100 transacciones/s. Batería, tirones y desgaste. | `services/log_repository.ts:48,58,77`, `db/database.ts:35-63` | Inicialización una sola vez, escritura por lotes, nivel `debug` apagado en release salvo «modo traza». | S |
| R2 | **La purga de logs solo corre al abrir la pantalla de Logs.** La tabla crece sin límite si no se abre. (El comentario dice tope 5 000; la constante vale 20 000.) | `screens/LogsScreen.tsx:70`, `services/log_repository.ts:20-21` | Purgar al arrancar la app y cada N inserciones. | S |
| R3 | **Home sigue sondeando la ECU con otras pantallas abiertas encima.** Todo compite por el mismo canal (Home + Dashboard a 500 ms + Telemetría + alertas cada 5 s); la pantalla activa va lenta. | `screens/HomeScreen.tsx:53`, `screens/DashboardScreen.tsx:147` | Pausar el sondeo de pantallas sin foco (`useIsFocused`). | S |

### Producto e interfaz

| # | Problema | Evidencia | Arreglo | Tamaño |
|---|---|---|---|---|
| U1 | **Home miente.** Coche fijo «Seat Ibiza 6F», tarjetas de salud siempre «sin datos», y el texto fijo «Sin códigos activos. Todo en rango.» aunque el testigo esté encendido. Problema de confianza y de seguridad. | `screens/HomeScreen.tsx:17,22-25,110-116` | Home alimentado por datos reales (VIN/último chequeo/alertas/DTC); sin datos → «Aún no has leído el coche» + botón. | M |
| U2 | **El primer resultado útil está a 10-12 toques.** Emparejar → aviso de «ejecuta el descubrimiento en Ajustes» → menú → Ajustes → descubrir → menú → Salud. Salud (lo más valioso) solo está en un menú con forma de avatar «DC». | `screens/DevicesScreen.tsx:126`, `components/AppHeader.tsx:32-39,118` | Barra inferior (Inicio, Salud, En vivo, Ajustes); descubrimiento automático tras conectar; 3 botones grandes en Home: «Leer averías», «Chequeo de 2 min», «Revisar coche de segunda mano». | M |
| U3 | **Demo y simulador enterrados** al final de Ajustes tras un interruptor. Quien no tiene adaptador nunca ve el valor de la app. | `components/RecordingSettingsSection.tsx:91-116` | «Probar sin adaptador» en Home vacío y en Dispositivos; distintivo «DEMO» fijo en la cabecera. | S |
| U4 | **Errores en crudo** (`String(e)`, mensajes del SDK, «Probe failed» en inglés). | `RecordingSettingsSection.tsx:45,62`, `HealthScreen.tsx:60,223,299`, `DevicesScreen.tsx:89,131` | `humanizeError()` central: timeout / NO DATA / desconexión / permisos → texto con acción («Da el contacto y reintenta»); el detalle va al log. | S |
| U5 | **El chequeo de salud no guía.** Instrucción estática de 13 px; el momento «arranca ahora» hay que adivinarlo; sin barra de progreso, sin Cancelar; si se pierde la conexión a mitad, sigue y da «sin datos». La pantalla puede apagarse. | `screens/HealthScreen.tsx:196-238`, `components/HealthSection.tsx` | Asistente por pasos: contacto → «ARRANCA AHORA» a pantalla completa con vibración → cuenta atrás de ralentí → resultado; Cancelar; abortar al desconectar; `expo-keep-awake`. | M |
| U6 | **El estado depende solo del color** (punto de 10 dp en veredictos, checks y DTC). Daltonismo, sol y lectores de pantalla. | `components/HealthSection.tsx:42-51,86`, `AppHeader.tsx:182` | Icono + palabra (Bien / Revisar / Problema) y `accessibilityLabel` por fila. | S |
| U7 | **Ajustes es protocolo puro** («PIDs/DIDs», «Negativo», «Bloqueado», «Copiar JSON», ECU 7E0). | `screens/SettingsScreen.tsx:17,117,164`, `lib/discovered_code_view.ts:17-23` | «Detectar sensores de mi coche → 38 encontrados»; lo técnico, en «Avanzado». | S |

---

## 3. P1 — deuda notable

### Protocolo OBD
- **P1-1 Cabecera fija `ATSH 7E0` con `ATH0`** (`elm327_device_connector.ts:24-25`): las lecturas OBD van solo a la ECU de motor (no a 7DF), los DTC de cambio/ABS no se ven, y con varias respuestas multi-frame no se sabe qué ECU contestó. → `ATH1`, parsear el CAN-ID (7E8-7EF), 7DF para modos 01/03/07, 7E0 solo para UDS. **M**
- **P1-2 Faltan tokens de error del ELM327** (`BUS ERROR`, `DATA ERROR`, `<RX ERROR`, `FB ERROR`, `LV RESET`, `BUS BUSY`, `ERR9x`) y `?` se detecta con `includes` (`elm327_codec.ts:17-24`). Hoy se reintentan como transitorios. **S**
- **P1-3 Init sin `ATAT1` ni timeout propio para `ATZ`** (3 s igual que el resto); los clones lentos fallan al conectar. **S**
- **P1-4 Cola del mutex sin prioridad**: alertas, chequeo y lecturas en vivo se esperan en orden de llegada; el mutex es global y sobrevive a una reconexión con operaciones huérfanas (`services/sensor_reader.ts:63`). → `TransportScheduler` por sesión con prioridad (alertas > interactivo > en vivo); `p-queue` lo da hecho. **M**

### Dominio
- **P1-5 Umbrales de tensión no adaptados al 1.0 TSI** (`health_check_service.ts:21-25`, `alert_engine.ts:40`): su alternador inteligente baja a ~12,3-12,8 V en crucero de forma normal → ámbar/rojo y alertas falsas. El PID 42 es la tensión del módulo, no la de bornes. → Umbrales por perfil de motor, carga como máximo sostenido, alerta solo si < 11,8 V durante X s. **S** *(Lo sitúo en P1 y no en P0 porque está sin verificar en el coche; si se confirma en la primera prueba, sube a P0.)*
- **P1-6 Consumo:** asume siempre mezcla estequiométrica; en retención (corte de inyección) cuenta consumo y a plena carga lo subestima. → PID 44 (lambda comandada) si existe, consumo 0 si PID 03 indica corte en deceleración, VE calibrable con repostajes. **S**
- **P1-7 Deriva:** línea base fija con los 10 primeros puntos para siempre; el CUSUM acumula todo el histórico → los cambios de estación se leerán como deriva. → Ventana deslizante y línea base reanclable. **S**

### Datos y arquitectura
- **P1-8 Sin migraciones de esquema:** `SCHEMA_VERSION` no se usa; la primera columna nueva romperá a quien actualice. Dos handles a la misma BD; DELETE+INSERT fuera de transacción (`discovery_repository.ts:59`). → `PRAGMA user_version` + migraciones numeradas. **S**
- **P1-9 Dos catálogos de sensores y dos caminos de lectura** (`lib/sensor_catalog.ts` heredado + catálogo empaquetado; `readSensor` vs `readCode`). → Migrar los pins `IDE…` y borrar el camino heredado. **M**
- **P1-10 Capas:** el dominio importa un tipo de la UI (`application/services/drift_detection.ts:2` ← `lib/health_view`); `HealthScreen.tsx` (75-284) orquesta casos de uso de transporte. → `Traffic` a `core/`, orquestación a hooks. **M**

### Interfaz
- **P1-11 Navegación doble e inconsistente:** cabecera nativa + cabecera propia a la vez en Salud y Ajustes; títulos repetidos; `handleNavigate` copiado en 4 pantallas. → Un único shell. **S**
- **P1-12 Elementos de desarrollador en Home:** «Probar conexión» (pide MAC a mano) y un botón deshabilitado «Borrar códigos DTC… no implementado» que contradice el descargo de solo lectura. → Quitar. **S**
- **P1-13 Legibilidad en el coche:** textos clave a 10-13 px, sin escala tipográfica en los tokens, bordes casi invisibles al sol, botones deshabilitados con opacidad 0,5. → `typography` en `theme/tokens.ts` (cuerpo ≥ 14, valores en vivo 32-48), bordes más visibles. **S**
- **P1-14 Gauge sin arco ni zonas y valores sin redondear** («13.4500000001 V») (`components/Gauge.tsx:62-70`); `LineChart` de ancho fijo y sin ejes (`components/LineChart.tsx:26`). **S**
- **P1-15 Toques por debajo de 48 dp** (avatar 34 dp, botones de sección ~26 dp, chips, enlaces de grabaciones) y faltan `accessibilityRole`/`State` en filas y botones. **S**
- **P1-16 Telemetría sondea todos los sensores** (no solo los visibles), re-render por lectura, `ScrollView.map` y sin `React.memo`. → `FlatList` + sondear solo lo visible + actualizar por lotes. **S**
- **P1-17 Seguridad al volante:** nada detecta que el coche se mueve. → Modo conducción con velocidad > 5 km/h: 2-3 valores grandes, sin listas ni campos de texto. **M**
- **P1-18 Alertas solo como notificación del sistema;** si se deniega el permiso, se pierden en silencio. → Banner en la app + vibración distinta por nivel + qué hacer («Para en cuanto sea seguro»). **S**
- **P1-19 DTC sin «qué hago ahora»:** no ordena por gravedad, sin resumen («1 avería grave»), «confirmada/pendiente», «MIL» y «freeze frame» sin explicar. Segunda mano sin consejo al comprador; VIN no copiable. PDF exportable aunque esté vacío. **S**
- **P1-20 Dispositivos:** muestra MAC y dBm, no destaca cuál es el adaptador OBD, sin consejos tras un escaneo vacío, dice «tablet». **S**

### Herramientas
- **P1-21 Expo 49 / RN 0.72:** no publicable en Google Play (targetSdk exigido mayor), problemas con Android 15/16. → Migración por saltos 49→51→52+ con ble-plx 3.x. **L**
- **P1-22 APK release firmado con la clave de depuración.** Si se cambia de clave más adelante, las actualizaciones no se instalan encima. → Keystore propio fuera del repo. **S**
- **P1-23 Permisos de más:** ubicación precisa siempre; falta `neverForLocation` en `BLUETOOTH_SCAN`; comprobar `POST_NOTIFICATIONS` (Android 13). **S**
- **P1-24 Peso muerto:** `packages/backend` (sigue compilándose en type-check y tests), `docker-compose`, `lerna`, `concurrently`, `detox` sin tests. → Archivar el backend y quitar dependencias. **S**
- **P1-25 Sin CI, ESLint ni Prettier;** el umbral de cobertura falla y nadie se entera. → GitHub Actions + `@typescript-eslint` + `eslint-plugin-react-hooks`. **S**

---

## 4. P2 — pulido

- MAC en claro en logs locales (`hooks/useConnection.ts:53`); comprobar que el anonimizador de trazas cubre la cabecera.
- `String(e)` en lugar de `errorMeta` en conexión (se pierde la traza).
- Escrituras BLE sin trocear por MTU (hoy no falla: todos los comandos < 20 B).
- `readSupportedPids` debería recorrer bitmaps hasta 0xC0.
- Ningún `maxFontSizeMultiplier`: probar con fuente del sistema grande.
- Decimales con punto en lugar de coma; textos dispersos (no listos para traducir); sin háptica; sin perfil de vehículo; no recuerda ni conecta solo al último adaptador; sin historial de chequeos.
- «Estado: OK/Warning/Error» en inglés; Orbitron y monoespaciada en textos pequeños restan legibilidad.

## 5. Faltan tests de

Corte BLE a mitad de petición (C2), concurrencia real en el mutex con latencias, respuestas multi-ECU con `ATH1`, migración de esquema, y SQLite real (siempre está mockeado: por eso R1 no se ve en tests).

---

## 6. Plan propuesto (en este orden)

| Bloque | Contenido | Por qué primero |
|---|---|---|
| **A. Conexión robusta** | C1, C2, C3, P1-2, P1-3 | Sin esto la primera prueba en el coche puede fallar por motivos ajenos a las features. |
| **B. Rendimiento y datos** | R1, R2, R3, P1-8 | Barato (S) y evita tirones y BD creciendo sin límite. |
| **C. Home veraz y primer uso** | U1, U2, U3, U4, P1-11, P1-12 | Lo que el usuario ve en el primer minuto. |
| **D. Flujos guiados y accesibilidad** | U5, U6, U7, P1-13…P1-20 | Hace la app usable por no expertos. |
| **E. Precisión de diagnóstico** | P1-1, P1-5, P1-6, P1-7 | Mejor tras la primera prueba real, con datos del TSI. |
| **F. Calidad de ingeniería** | P1-4, P1-9, P1-10, P1-24, P1-25, cobertura | Base para seguir creciendo. |
| **G. Plataforma** | P1-21, P1-22, P1-23 | Solo bloquea si se publica en Google Play. |

Cada bloque cabe en 1-2 SPECs S/M.

---

## 7. Estado del bloque G (plataforma, 2026-11-29)

La app no se publica en ninguna tienda (APK personal instalado a mano), así que el bloque G se recorta a lo que afecta a ese APK.

- **P1-23 hecho.** `packages/mobile/plugins/with_android_permissions.js` fija el manifest: `BLUETOOTH`/`BLUETOOTH_ADMIN`/`ACCESS_FINE_LOCATION` con `maxSdkVersion=30`, `BLUETOOTH_SCAN` con `neverForLocation`, `BLUETOOTH_CONNECT`, `POST_NOTIFICATIONS`. Quita lo que inyectaban las librerías y no se usa: push FCM, badges de lanzador, `RECEIVE_BOOT_COMPLETED`, el install referrer, almacenamiento externo, overlay, ubicación aproximada y el `<uses-permission-sdk-23>` de ubicación sin límite de ble-plx. Comprobado en el manifest fusionado del APK release. Quedan `INTERNET`, `VIBRATE`, `ACCESS_NETWORK_STATE` y `WAKE_LOCK` (RN/expo-notifications).
- **P1-21 diferido** a `specs/backlog/0055_PLATFORM_ExpoUpgrade.md`: son tres SDK mayores con cambios que rompen sqlite y ble-plx, y no hay hardware para comprobar BLE. Es una L.
- **Fuera de alcance porque solo sirven para Google Play:** keystore de subida y firma propia (P1-22: el APK sigue firmado con la `debug.keystore` del template de prebuild, que es fija, así que las actualizaciones se instalan encima), targetSdk exigido por la tienda, ficha y políticas.
- **Sin verificar:** escaneo y conexión BLE con `neverForLocation` en un móvil real (Android 12+ y ≤ 11), y la notificación en Android 13+. Esto lo tiene que comprobar el usuario.
