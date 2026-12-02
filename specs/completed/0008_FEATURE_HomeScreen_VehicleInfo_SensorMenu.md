# SPEC: Home Screen, Vehicle Info & Sensor Selection Menu

## Objetivo
Convertir la app en un shell usable: una pantalla principal con bienvenida + información básica del vehículo (Seat Ibiza 6F) y un menú para elegir qué sensor escanear; al elegir uno, navegar al dashboard en tiempo real (SPEC 0006) parametrizado para ese sensor.

## Problema/Contexto
Hoy `App.tsx` apila `HomeScreen` (scaffold trivial: título + estado) y `DashboardScreen` (fijado a un único sensor `IDE00193`) una encima de otra, sin navegación. El usuario, tras ver el simulador, quiere "algo más completo": una home real con bienvenida/info del vehículo y poder **elegir qué escanear** entre los sensores soportados, no solo ver la presión de AC hardcodeada.

## Reconciliación con el dominio actual (Paso 1 — verificado contra el código real)
- **Sensores realmente soportados** (de `packages/backend/src/infrastructure/odx_formulas.json`, fuente de verdad):
  | DID | Nombre | Unidad | Tipo | Rango normal |
  |---|---|---|---|---|
  | IDE00193 | Presión Refrigerante HVAC | bar | LINEAR | 5–16 |
  | IDE00201 | Corriente N280 Compresor | mA | LINEAR | 0–300 |
  | IDE00202 | Estado Activación Compresor | boolean | BITFIELD | on/off |
  El menú debe listar **estos 3** (no sensores inventados). Al añadir un DID al catálogo backend, debería aparecer aquí (ver decisión D2).
- **No hay navegación**: `App.tsx` no usa React Navigation (no instalado). Comentario existente: "promote to a navigator when a third screen lands".
- **`DashboardScreen` está hardcodeado**: `const DID = 'IDE00193'` y `GAUGE_MIN/MAX = 0/25`. Para escanear otros sensores hay que **parametrizarlo** (DID + metadatos). El sensor `IDE00202` es boolean → NO encaja en Gauge/LineChart; necesita una vista on/off.
- **Runtime**: el endpoint de lectura da 503 con el stub BLE → la home y el dashboard deben degradar con gracia (mostrar estado, no crashear).

## Decisiones necesarias antes de orquestar (recomendación del redactor; confirmar)
- **D1 — Navegación**: **DECIDIDO por el usuario (2026-07-05): React Navigation** (`@react-navigation/native` + `@react-navigation/native-stack` + `react-native-screens` + `react-native-safe-area-context`, instaladas vía Expo). Navegación estándar y escalable. Se crea un `RootNavigator` (stack): Home → Dashboard(sensor). `App.tsx` usa `NavigationContainer`. Reemplaza el apilado actual HomeScreen+DashboardScreen.
- **D2 — Origen de la lista de sensores**: (recomendado) **constante en mobile** `lib/sensor_catalog.ts` que refleje el catálogo (3 sensores), simple y sin red. Alternativa: nuevo endpoint backend `GET /api/sensors` (fuente única real, evita drift, pero es trabajo backend). 
- **D3 — 3D del vehículo**: **DIFERIDO a SPEC 0009** (no incluido aquí). Motivo: requiere `expo-gl` + `expo-three`/three.js + un asset `.glb` del modelo que no existe en el repo → es M-L por sí solo y es el mayor punto de incertidumbre. Esta SPEC deja en la home un **placeholder** (imagen/ilustración del coche o una tarjeta reservada) marcado como "modelo 3D próximamente", para no bloquear el shell. Ver "3D — nota" abajo.

## Requisitos Funcionales
- [x] RF1: `HomeScreen` muestra una bienvenida y una tarjeta de "Información del vehículo" (marca/modelo Seat Ibiza 6F, plataforma MQB A0, y estado de conexión actual del `device_store`).
- [x] RF2: `HomeScreen` muestra un placeholder visual central para el modelo del vehículo (imagen/ilustración) con la etiqueta "Modelo 3D — próximamente" (el 3D real = SPEC 0009).
- [x] RF3: `HomeScreen` muestra un menú/lista de sensores escaneables (los 3 del catálogo) con nombre y unidad.
- [x] RF4: Al pulsar un sensor del menú, navegar al `DashboardScreen` de ese sensor (DID + metadatos).
- [x] RF5: `DashboardScreen` se parametriza por sensor: acepta el DID, nombre, unidad y rango; usa Gauge/LineChart para sensores LINEAR y una vista on/off para BITFIELD (IDE00202).
- [x] RF6: Botón "Volver" desde el dashboard a la home.
- [x] RF7: Degradación con gracia si no hay lectura (503/stub): estados claros, sin crash.

## Requisitos No-Funcionales
- Sencillez y robustez sobre todo (prioridad del usuario); documentación (JSDoc) en cada pieza.
- Sin dependencias nativas nuevas si se elige D1/D2 recomendados.
- No romper los 73 tests mobile existentes; el `DashboardScreen` parametrizado debe seguir cumpliendo sus CAs de 0006 para IDE00193.

## Criterios de Aceptación
- [x] CA1: La home renderiza bienvenida + tarjeta de info del vehículo + estado de conexión.
- [x] CA2: El menú lista exactamente los 3 sensores del catálogo con su nombre y unidad.
- [x] CA3: Pulsar un sensor navega al dashboard de ese DID (el título/valor del dashboard corresponde al sensor elegido).
- [x] CA4: El dashboard de un sensor LINEAR (IDE00201, mA, 0–300) muestra Gauge/LineChart con su rango correcto (no el 0–25 hardcodeado).
- [x] CA5: El dashboard del sensor BITFIELD (IDE00202) muestra una vista on/off (no un gauge numérico).
- [x] CA6: "Volver" regresa a la home; el placeholder 3D es visible con su etiqueta.
- [x] CA7: Con el backend caído (503), la home y el dashboard no crashean (estado degradado).

## Restricciones Arquitectónicas
- Clean/SRP: catálogo de sensores como dato (`lib/sensor_catalog.ts`, D2), navegación como estado simple (App.tsx, D1), `HomeScreen` presentacional + acción de navegar, `DashboardScreen` recibe props (no hardcode). Componentes de presentación sin fetch dentro.
- Reutilizar lo existente: `useAutoRefresh`, `sensor_api.getSensorReading`, `classifyReading/pushReading`, `useSensorHistory` (persistencia 0007), Gauge/AlertBanner/LineChart. Añadir solo un componente `BooleanIndicator` para el BITFIELD.
- Tipos: usar `SensorReadingResponseDTO`; definir un `SensorCatalogEntry { did, name, unit, kind: 'LINEAR'|'BITFIELD', min?, max? }`. Sin `any`, funciones ≤20 líneas, imports `@/`.

## Archivos Afectados (previsto)
- `packages/mobile/src/lib/sensor_catalog.ts` (new) — los 3 sensores + tipo `SensorCatalogEntry` (D2)
- `packages/mobile/src/screens/HomeScreen.tsx` (modificar) — bienvenida + info vehículo + placeholder + menú
- `packages/mobile/src/components/SensorMenu.tsx` (new) — lista de sensores pulsable
- `packages/mobile/src/components/VehicleInfoCard.tsx` (new) — tarjeta de info + placeholder 3D
- `packages/mobile/src/components/BooleanIndicator.tsx` (new) — vista on/off para BITFIELD
- `packages/mobile/src/screens/DashboardScreen.tsx` (modificar) — parametrizar por `SensorCatalogEntry` (recibido por route params) + botón/gesto volver; ramificar LINEAR vs BITFIELD; conservar el comportamiento actual para IDE00193
- `packages/mobile/src/navigation/RootNavigator.tsx` (new) — stack navigator Home → Dashboard(sensor) con tipos de params (D1, React Navigation)
- `packages/mobile/src/App.tsx` (modificar) — `NavigationContainer` + `RootNavigator` (reemplaza el apilado actual)
- `packages/mobile/package.json` — +`@react-navigation/native`, `@react-navigation/native-stack`, `react-native-screens`, `react-native-safe-area-context` (instaladas por el orquestador antes de orquestar)

## Data Flow
```
App (estado: 'home' | {sensor})
  ├─ HomeScreen(onSelect) → VehicleInfoCard + placeholder 3D + SensorMenu(catalog)
  │     └─ onSelect(entry) → App setState({sensor: entry})
  └─ DashboardScreen(sensor, onBack)
        ├─ LINEAR  → Gauge(min,max) + LineChart + AlertBanner  (como 0006, parametrizado)
        └─ BITFIELD→ BooleanIndicator(value)
        polling useAutoRefresh → getSensorReading(sensor.did) → persist (0007)
```

## 3D — nota (por qué se difiere, D3)
En React Native/Expo el 3D real exige `expo-gl` + `expo-three` (three.js) + un asset `.glb` del Seat Ibiza (no existe en el repo; habría que modelarlo/obtenerlo con licencia). Es un esfuerzo M-L propio y el mayor riesgo técnico/rendimiento. Esta SPEC entrega el shell con un placeholder; el 3D se aborda en **SPEC 0009 (propuesta)** con su decisión de enfoque: (a) 3D real expo-gl/three + asset, (b) render simple/rotación de imagen, (c) modelo genérico. Así el usuario ve la app "más completa" ya, sin bloquearla en el asset 3D.

## Tests Requeridos (ligeros — prioridad del usuario)
- `sensor_catalog`: contiene los 3 DID esperados con metadatos correctos.
- `HomeScreen` (smoke): renderiza bienvenida + card + menú con 3 items; `onSelect` se dispara con el DID correcto.
- `DashboardScreen` parametrizado: con un sensor LINEAR usa Gauge (rango del sensor); con BITFIELD usa BooleanIndicator; regresión de IDE00193 (0006) sigue verde.
- `App`: el switch de estado alterna home↔dashboard (smoke).
- Regresión: los 73 tests mobile existentes verdes.

## Esfuerzo Estimado
- [X] M (shell + navegación + parametrización del dashboard; 3D excluido)
- Wall-clock agentes esperado: ~60-90 min nominal; real probable ~15-25 min de agente activo (§4.1: ~3-4x menos).

## Retrospective — SPEC 0008

_(Primera SPEC creada vía `/spec-writer` en esta sesión. Retrospective inline (ahorro de agentes por la preocupación de consumo del usuario); mismo alcance.)_

### Qué salió bien
- **`/spec-writer` con reconciliación previa** produjo una SPEC 7.8/10 aterrizada contra el código real: cazó que la petición ("modelo 3D en mitad de la pantalla") exigía dependencias pesadas + un asset inexistente, y separó el 3D a una SPEC 0009 futura, entregando ya un shell útil (home + menú + navegación + dashboard parametrizado).
- **Fix del defecto de clasificación sin romper 0006**: el Arquitecto detectó que `classifyReading` hardcodea límites físicos `[2,25]` (HVAC) → el sensor de corriente (mA 0-300) daría 'Error' permanente. En vez de diferirlo (propuesta del Arquitecto) o de modificar `classifyReading` (rompería tests de 0006), el orquestador añadió una función nueva `classifyByRange(value,min,max)` en `lib/sensor_catalog.ts` y la usó en la rama LINEAR. Correcto para todos los sensores, cero regresión (0006 dashboard tests verdes por visibilidad del banner).
- **Retrocompat impecable**: `DashboardScreen` dual-props (prop `sensor` > route param > DEFAULT_SENSOR) → los 6 tests de 0006/0007 siguen verdes sin tocarlos; parametrización + ramas LINEAR/BITFIELD nuevas encima.
- React Navigation integrado (stack Home→Dashboard) con el mock jest de safe-area-context documentado; 95/95 mobile verde.

### Qué salió mal / deuda
- **`classifyReading` queda sin uso en producción** (superseded por `classifyByRange`); sigue exportada y testeada en `sensor_status.ts`. Deuda menor: consolidar en una única función de clasificación (parametrizable por límites físicos/normales) en una SPEC futura. No se toca ahora para no ampliar blast radius.
- **NIT UX**: `LinearView` con `reading===null` (antes del primer fetch, ~500ms) muestra status 'Error' + AlertBanner. Transitorio; podría mostrarse un estado "cargando" neutro. No bloqueante.
- **Anomalía de wall-clock**: el agente Dev reportó ~105 min de duración wall vs ~73k tokens (uso normal) — probable stall/idle, no trabajo activo. Enturbia el datapoint de esta feature (ver §4.1).

### Precisión de estimación (7º datapoint, con salvedad)
- Estimado: M / ~60-90 min (o ~15-25 real) — Real: Architect ~3min + Tests ~2min activos; Dev con duración wall anómala (~105 min elapsed, ~73k tokens → probable idle). Descontando la anomalía, el trabajo activo encaja en el patrón ~3-4x por debajo del nominal. Registrar como datapoint "sucio".

### Patrones para skill reutilizable
- `rn-navigation-catalog-driven-ui` (en SKILLS.md): React Navigation native stack + pantalla parametrizada por route params con default retrocompatible + menú guiado por catálogo de datos + `classifyByRange` (clasificación por el rango del propio sensor).

### Acción sobre CLAUDE.md / templates
- §4.1: 7º datapoint (con la salvedad de la anomalía de wall-clock del Dev).
- Deuda anotada: unificar `classifyReading`/`classifyByRange`; el 3D real = SPEC 0009 (pendiente de elegir asset .glb — investigación de fuentes ya hecha, Sketchfab CC-BY).
- Nota: fue la 1ª SPEC vía `/spec-writer`; el flujo spec-writer→reconciliación→orquestación funcionó end-to-end.
