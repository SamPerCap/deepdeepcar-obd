# SPEC: UI de telemetría dirigida por el catálogo descubierto + redefinición de identidad de producto en docs

## Objetivo
Que las pantallas de telemetría (Home, Telemetría avanzada, Dashboard por-sensor, widgets anclables) se alimenten de la lista real de sensores identificados del vehículo (descubrimiento SQLite × catálogo empaquetado, SPECs 0032/0033) en vez de los 3 DIDs HVAC hardcodeados, y actualizar la documentación de identidad del proyecto a la redefinición de producto: telemetría y diagnóstico genéricos de cualquier vehículo.

## Problema/Contexto
Tras 0032 (identificación) y 0033 (lectura generalizada), la UI sigue cableada al catálogo estático de 3 sensores. Estado real verificado:
- `TelemetryAdvancedScreen.tsx:21` — `CATALOG_DIDS = SENSOR_CATALOG.map(...)`: la vista avanzada lista exactamente 3 sensores, ignore lo que ignore o descubra el coche real.
- `HomeScreen.tsx:117` — `<SensorMenu sensors={SENSOR_CATALOG} .../>`: el menú de la Home son los 3 paneles HVAC por los que preguntó el usuario (2026-07-22), origen de esta serie de SPECs.
- `sensor_display_catalog.ts:28` — `DEFAULT_PINNED = ['IDE00193','IDE00201','IDE00202']` y `normalizePinned()` filtra a `DISPLAY_META` (solo 3 DIDs): es imposible anclar nada que no sea HVAC.
- `DashboardScreen` recibe `{ sensor: SensorCatalogEntry }` por navegación (`HomeScreen.tsx:45-47`): solo sabe pintar entradas del catálogo estático.
- El descubrimiento ya persiste su resultado en SQLite por `(vehicleId, ecuAddress)` (`discovery_repository.ts`), y la pantalla de Ajustes (SPEC 0028) ya lo ejecuta y lista — pero ninguna pantalla de telemetría lo consume.
- Identidad desactualizada: `CLAUDE.md §1` aún dice "lee datos de vehículos (sensores, DTCs, HVAC)" con Seat Ibiza como referencia central; `README.md` y `docs/index.html` igual. La redefinición (2026-07-22) está solo en memoria de sesión.

## Requisitos Funcionales
- [x] RF1: Fuente de datos de UI unificada: un hook/selector (`useIdentifiedCatalog()` o equivalente que fije el Arquitecto) que lee los `DiscoveredCode` persistidos, aplica `identifyCodes()` (0032) y expone la lista de sensores del vehículo: identificados (con nombre/unidad/categoría) y sin identificar (etiqueta técnica + payload). Si no hay descubrimiento aún, expone el catálogo VAG curado como fallback (los 3 HVAC siguen visibles de serie — generalización, no borrado) más un aviso "ejecuta el descubrimiento en Ajustes".
- [x] RF2: `TelemetryAdvancedScreen` pasa a listar esa fuente completa: categorías derivadas del catálogo (patrón `listCategories`/`filterByCategory` existente, generalizado), chip de estado para los no identificados ("Sin identificar"), anclaje disponible para cualquier sensor identificado (los sin fórmula no son anclables — no hay valor que trazar).
- [x] RF3: Home generalizada: el `SensorMenu` HVAC se sustituye por la entrada catálogo-dirigida (mismo componente alimentado por RF1, o acceso destacado a la vista avanzada — composición exacta la decide el Arquitecto manteniendo el shell Revlink de 0025). Los 3 sensores HVAC aparecen si están en el catálogo/descubrimiento, como cualquier otro.
- [x] RF4: Anclaje generalizado: `DEFAULT_PINNED`/`normalizePinned` dejan de estar limitados a los 3 DIDs — el default pasa a ser los primeros N identificados-con-fórmula del vehículo (o el fallback VAG si no hay descubrimiento); `MAX_WIDGETS=3` se conserva. El almacenamiento de pins existente (`widget_repository`) persiste refs `kind`+`code` (migración retro-compat de los pins guardados con formato DID actual — el Arquitecto especifica la migración con grep del formato persistido real).
- [ ] RF5 (DIFERIDO a SPEC 0035 — ver Reconciliación de alcance): `DashboardScreen` acepta cualquier sensor identificado (PID o DID) vía el ref genérico de 0033, conservando las tres formas de render existentes (`gauge`/`line`/`boolean` de `sensor_display_catalog.ts`) con defaults razonables para sensores estándar sin `DISPLAY_META` curado (el Arquitecto fija la heurística: p. ej. line por defecto, gauge si hay min/max).
- [x] RF6: Redefinición de identidad en docs: `CLAUDE.md §1` (Propósito), `README.md` y la intro de `docs/index.html` reflejan el objetivo nuevo — "diagnóstico y telemetría de cualquier vehículo vía auto-descubrimiento con catálogo offline; VAG/Ibiza como primer vehículo curado, no como objetivo del producto". El botón "Diagnóstico BLE (RF7)" de Home se renombra a etiqueta de usuario ("Probar conexión") manteniendo su testID y su función (sigue pendiente la validación hardware de 0024).

## Requisitos No-Funcionales
- Se mantiene el sistema de diseño Revlink (tokens/patrones de 0025-0027) — esta SPEC recompone pantallas, no restyle.
- Presentación pura + hooks: las pantallas siguen sin lógica de dominio; todo lo computable vive en `lib/` puro testeable.
- Sin hardware para el núcleo: todo verificable con SQLite/`identifyCodes` y lecturas mockeadas; el aspecto final en dispositivo es CA manual.
- Cero dependencias nuevas.

## Criterios de Aceptación
- [x] CA1: con un descubrimiento simulado en SQLite (PIDs 0C/0D SUPPORTED + DID 0093 SUPPORTED + un PID desconocido SUPPORTED + varios NOT_SUPPORTED), la vista avanzada lista RPM, velocidad y presión HVAC identificados con nombre/unidad, el desconocido como "Sin identificar", y nada de los no soportados.
- [x] CA2: sin descubrimiento persistido, la vista avanzada y la Home muestran el fallback VAG (3 sensores HVAC) más el aviso de descubrimiento — ninguna pantalla queda vacía ni crashea.
- [x] CA3: anclar un PID estándar identificado lo muestra en el grid de la Home con lectura viva (lectura mockeada en test; real en CA6).
- [x] CA4: los pins persistidos con el formato antiguo (DIDs HVAC) sobreviven la migración de RF4 y se siguen mostrando.
- [x] CA5: suite mobile completa verde; los tests existentes de `HomeScreen`/`TelemetryAdvancedScreen`/`DashboardScreen`/`usePinnedWidgets` afectados se actualizan en el mismo ciclo (grep de llamadores obligatorio en el contrato, reglas `docs/LESSONS.md §35/§36`).
- [ ] CA6 (PENDIENTE — manual, verificación del usuario, con hardware): en el coche real tras un descubrimiento, la Home muestra telemetría en vivo de sensores estándar del vehículo (no HVAC) y el Dashboard de uno de ellos rinde con valores plausibles.
- [ ] CA7 (PENDIENTE — manual, verificación del usuario): la composición visual de Home/Telemetría en dispositivo respeta el look Revlink (sin regresión visual grosera respecto a las capturas actuales).

## Restricciones Arquitectónicas
- Clean Architecture: RF1 es un hook de aplicación sobre repositorio+`identifyCodes` puros; las pantallas consumen props/hooks.
- El fallback de RF1 evita el estado vacío sin inventar datos: catálogo curado ≠ lecturas simuladas (regla del proyecto desde 0025: "conectados a estado real, nunca simulado").
- Cero dependencias nuevas.

## Archivos Afectados (previsto)
- `packages/mobile/src/hooks/useIdentifiedCatalog.ts` (NUEVO — RF1)
- `packages/mobile/src/screens/TelemetryAdvancedScreen.tsx`, `HomeScreen.tsx`, `DashboardScreen.tsx` (MODIFICADOS)
- `packages/mobile/src/components/SensorMenu.tsx`, `TelemetryWidgetGrid.tsx`/`TelemetryWidgetCard.tsx` (MODIFICADOS según composición del Arquitecto)
- `packages/mobile/src/lib/sensor_display_catalog.ts` (MODIFICADO — RF4/RF5), `packages/mobile/src/services/widget_repository.ts` (MODIFICADO — migración de pins)
- `packages/mobile/src/navigation/types.ts` (MODIFICADO — params de Dashboard genéricos)
- `CLAUDE.md`, `README.md`, `docs/index.html` (MODIFICADOS — RF6)
- Tests de todo lo anterior.

## Reconciliación de alcance (2026-07-22, orquestador — corte previsto por esta misma SPEC)
El Arquitecto evaluó el tamaño como M-alto rozando L y aplicó el corte que la sección de autoevaluación de esta SPEC ya nombraba como el natural: **RF5 (Dashboard genérico para cualquier sensor) se difiere a una SPEC 0035 propia**, junto con la cláusula de CA6 que lo ejercita ("el Dashboard de uno de ellos rinde con valores plausibles"). `DashboardScreen.tsx`, `navigation/types.ts` y `DashboardScreen.test.tsx` no se tocan en este ciclo; el Dashboard sigue funcionando para las entradas VAG actuales vía el flujo existente. Quedan DENTRO: RF1-RF4 y RF6, CA1-CA5 (headless), CA6 (sin la cláusula Dashboard) y CA7 (manuales). Justificación completa: contrato §0/§11.1.

## Dependencias / orden
- Depende de SPEC 0032 y SPEC 0033 completadas. Cierra la serie de redefinición (salvo RF5 → SPEC 0035).
- CA6 comparte la sesión de hardware pendiente con 0024 RF7 y 0033 CA6 (una sola sesión de coche puede validar las tres).

## Esfuerzo Estimado
- [X] M — recomposición de 3 pantallas + 1 hook nuevo + migración de pins, sin dominio nuevo; rango wall-clock de agentes esperado 40-70 min (`docs/LESSONS.md §2`; es la SPEC con más superficie de UI y más tests preexistentes afectados de la serie).

## Notas de calibración prompt-score (autoevaluación)
- Claridad 9 · Especificidad 8 (todos los puntos de acoplamiento actuales citados con fichero:línea; dos composiciones quedan al Arquitecto con sus reglas) · Contexto 9 (redefinición fechada + estado real verificado) · Accionabilidad 8 (RF1-RF5 concretos; migración de pins requiere grep previo especificado) · Alcance 7-8 (M alto — es la mayor de la serie; si el Arquitecto la ve L, dividir Dashboard genérico (RF5) a una SPEC 0035 propia es el corte natural). **Score ≈ 8.2/10 → PASA.**

## Cierre (2026-07-22)

Completada con el corte de alcance previsto: RF1-RF4 y RF6 entregados; RF5 (Dashboard genérico) diferido a SPEC 0035 (backlog). La Home y la Telemetría avanzada se alimentan ahora del catálogo identificado (descubrimiento SQLite x catálogo 0032, fallback VAG curado sin lecturas simuladas); el SensorMenu HVAC desaparece y sus 3 sensores pasan a ser entradas normales del catálogo; los pins migran a refs canónicas con retro-compat verificada; la identidad del producto queda redefinida en CLAUDE.md/README/index.html.

Cifras verificadas (orquestador, 2026-07-22): mobile 476/476 tests (55 suites, +29 netos), cobertura 91.91% statements; backend 715/715 sin cambios; tsc limpio. Review: CHANGES_REQUIRED con 2 hallazgos (regresión de intención en un test de usePinnedWidgets tras el cambio de DEFAULT_PINNED, corregida sembrando estado bajo el cap; backlog 0035 ausente, creado) -> ambos cerrados y re-verificados: CONFIRMED_CLOSED -> APPROVED.

CA6/CA7 pendientes de verificación manual del usuario en dispositivo (misma sesión de hardware que 0024 RF7 y 0033 CA6).

## Retrospective

**Estimado vs. real**: M-alto rozando L / 40-70 min nominal → ≈70-80 min wall real (extremo alto, ver `docs/LESSONS.md §2`, 12º datapoint). El corte de alcance previsto por la propia SPEC se aplicó tal cual (RF5 diferido a SPEC 0035); la desviación al alza viene de la ronda de fix post-Review (2 hallazgos) más un incidente de recuperación de fichero, ninguno de los dos indicativo de mala calibración del rango M en sí.

**Qué salió bien**: el Arquitecto generalizó `getDisplayMeta` de forma que 5 módulos/hooks (`TelemetryWidgetGrid`, `TelemetryWidgetCard`, `usePinnedWidgets`, `useLiveReadings`, `widget_store`) quedaron intactos — CA3 salió gratis. Tests∥Dev volvieron a salir verdes a la primera sobre el contrato persistido (4º ciclo consecutivo de la excepción "NUNCA Fable" en Architect+Dev sin agotar límite de sesión, `docs/LESSONS.md §40`).

**Qué salió mal (2 hallazgos nuevos, ver `docs/LESSONS.md §45` y `§46`)**:
1. La tabla test-a-test del contrato (§9) clasificó `usePinnedWidgets.test.tsx` como "VERDE por diseño" mirando solo su dependencia de forma de `DEFAULT_PINNED` (uso simbólico), sin distinguir que uno de sus casos también dependía del VALOR LITERAL `'IDE00193'` — al migrar `DEFAULT_PINNED` a refs canónicas, ese literal dejó de ser miembro y el test pasaba por la rama equivocada (cobertura de unpin perdida en silencio). Fix trivial de 1 línea, aplicado por el orquestador.
2. Un `mv` de Docs mal escapado (rutas con `&&`/backslashes sin escapar en PowerShell) renombró la SPEC a un nombre de fichero corrupto en vez de moverla a `specs/completed/`. Docs reportó honestamente "el fichero no existe" — pero el contenido seguía intacto bajo el nombre corrupto. El orquestador lo localizó inventariando el árbol con `find` y lo restauró al nombre correcto sin pérdida de datos.

**Regla viva nueva**: extensión del bullet de Arquitecto (§35/§36/§44) en `CLAUDE.md` para exigir que la tabla test-a-test distinga dependencia de forma vs. de valor literal cuando el contrato cambia el CONTENIDO de una constante compartida; y nota de verificación de destino tras cualquier `mv` de un fichero de SPEC (`CLAUDE.md`, sección de comandos de verificación).

**Cierre de la serie 0032-0034**: con esta SPEC se completa la redefinición de producto iniciada en 0032 (catálogo de identificación) y continuada en 0033 (lectura viva generalizada) — la Home y la Telemetría avanzada ya no dependen del catálogo estático de 3 sensores HVAC. Queda pendiente SPEC 0035 (Dashboard genérico para cualquier sensor), ya creada en `specs/backlog/`, más la verificación manual con hardware (CA6/CA7 de esta SPEC, compartida con 0024 RF7 y 0033 CA6).
