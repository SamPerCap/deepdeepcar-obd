# SPEC: Sistema de diseño REVLINK — tokens + topnav + shell de la Home

## Objetivo
Adoptar el sistema visual del diseño adjunto (`docs/design/Diseño-UI-telemetría-OBD/`) en la vista `#home` existente: tokens de color/tipografía, cabecera (topnav) con menú de perfil, widget hero del vehículo y quick actions — conectados a datos reales, sin tocar el router SPA ni los flujos ya funcionando (conexión de dispositivo, visor 3D).

## Problema/Contexto
El usuario adjuntó un diseño completo (REVLINK) con 3 pantallas HTML exportadas por una herramienta de diseño externa. La web actual (`packages/backend/public/`) es una SPA de una sola página con router por hash (`#home`, `#devices`, `#dashboard`) y una paleta de colores propia (`css/app.css`, hex plano: `--bg:#0e1116`, `--accent:#2ecc71`...). El diseño usa una paleta `oklch()` distinta, tipografía Orbitron/JetBrains Mono, y datos de ejemplo inventados (vehículo "BMW M4", VIN falso, 14 sensores simulados con `Math.random()`).

## Reconciliación de alcance (decisiones ya tomadas con el usuario, 2026-07-11)
- **Routing**: se mantiene la SPA de hash-router existente. Esta SPEC no crea archivos HTML nuevos; extiende `#home` dentro de `index.html`. Las pantallas "Ajustes" y "Telemetría avanzada" del diseño se implementan como nuevas secciones hash (`#ajustes`, `#telemetry-advanced`) en SPECs posteriores (0020, 0021), NO como `ajustes.html`/`telemetria-avanzada.html` sueltos.
- **Datos de vehículo**: el diseño usa "BMW M4 (2024)" como placeholder de la herramienta de diseño, no un dato real del dominio. Se sustituye por `VEHICLE_INFO` real (`packages/backend/public/js/vehicle_info.js`: Seat Ibiza 6F, MQB A0). VIN y matrícula no existen en el dominio actual — se muestran como `—` (ya es el patrón que usa el propio diseño para "Matrícula").
- **Marca**: "REVLINK" es el nombre de producto placeholder de la herramienta de diseño, no una decisión de marca del usuario para este proyecto. Se sustituye el texto de marca por "DeepDeepCar" (el `<h1 class="app-title">` actual dice "Coche", desactualizado tras el rename de 2026-07-10 — esta SPEC lo corrige de paso). El icono SVG de marca (geometría abstracta) se conserva tal cual, es genérico.
- **Health cards del hero (batería / refrigerante)**: NO existe ningún DID real que mida voltaje de batería ni temperatura de refrigerante del motor hoy (el catálogo real de 3 sensores es HVAC/compresor, ver SPEC 0004). Se muestran en estado **"Sin datos"** permanente (reutilizando el patrón `degradedVm`/`nodata` ya usado en `dashboard.js`, SPEC 0014), NUNCA con datos inventados. Cuando exista un DID real para alguno de los dos (vía descubrimiento SPEC 0017), esta SPEC no necesita cambios — el componente ya sabe pintar `ok`/`warn`/`danger`/`nodata`.
- **Panel de alertas / borrar DTC**: no existe lectura ni borrado de DTCs en el backend (Modo 03/04 UDS no implementado). El panel se muestra en su **estado vacío** ("Sin códigos activos. Todo en rango.") de forma permanente, y el botón "Borrar códigos DTC" se deja **deshabilitado** con un `title` explicando que requiere una SPEC de backend futura no escrita todavía. No se simulan códigos falsos.
- **Quick action "Dispositivo conectado/Reconectar"**: NO se reimplementa con `setTimeout` simulado como en el diseño — se liga a `connectDeviceTransport()` (`api_client.js`, ya implementado en SPEC 0011) sobre el dispositivo favorito/activo.
- **Quick action "Emparejar nuevo OBD"**: reutiliza el flujo real ya existente de `#devices` (`listDevices()`/`createDevice()`), NO la lista de dispositivos Bluetooth falsos (`ELM327-A32F`, etc.) del diseño. Si no hay un flujo de escaneo BLE real disponible todavía (RF1 de SPEC 0011 sigue pendiente de hardware), el modal reutiliza el formulario de alta manual ya construido en `#devices`.

## Requisitos Funcionales
- [x] RF1: Migrar los tokens de color/tipografía/radio/sombra del diseño (`css/app.css` del export: variables `--bg`, `--surface`, `--fg`, `--accent`, `--success`, `--warn`, `--danger`, fuentes `Orbitron`/`JetBrains Mono` vía Google Fonts, `--radius`) a `packages/backend/public/css/app.css`, reemplazando la paleta hex actual. Aplican globalmente (afecta también a `#devices`/`#dashboard` ya existentes — CA de regresión visual, no solo la Home).
- [x] RF2: Topnav restyle: marca "DeepDeepCar" + subtítulo "TELEMETRÍA OBD", `conn-pill` ligado al estado real de `#connection-status` (mapea `status--connected`/`status--disconnected` existente a los 3 estados visuales `connected`/`connecting`/`disconnected` del diseño), menú de perfil con enlaces reales: Home (`#home`), Telemetría avanzada (`#telemetry-advanced`, placeholder hasta SPEC 0020 exista — enlace visible pero puede quedar sin destino hasta entonces, documentarlo), Ajustes (`#ajustes`, idem hasta SPEC 0021), "Cerrar sesión" deshabilitado (no hay auth backend en este proyecto).
- [x] RF3: Hero del vehículo: usa `VEHICLE_INFO` real; badge de estado de enlace (`Enlace activo` / `Sincronizando…` / `Sin enlace`) ligado al estado real de conexión (no a un timer simulado).
- [x] RF4: Health cards (batería, refrigerante) en estado `nodata` permanente con el patrón visual del diseño (barra vacía, etiqueta "Sin datos"), documentado como bloqueado por ausencia de DID real.
- [x] RF5: Quick actions (3 botones): conectar/reconectar dispositivo real, emparejar (reutiliza flujo `#devices`), borrar DTC (deshabilitado + tooltip explicativo).
- [x] RF6: Efecto decorativo `scanlines` (overlay CSS puro) portado sin impacto de rendimiento medible (no JS, no re-render).
- [x] RF7: Panel de alertas en estado vacío permanente (sin datos falsos).

## Requisitos No-Funcionales
- No romper ningún test existente de `#devices`/`#dashboard`/`#home` (SPEC 0005, 0006, 0007, 0008, 0012-0015).
- Mismo patrón arquitectónico ya establecido: render puro testeable con jsdom + wiring IO separado (SPEC 0014).
- Responsive: sin scroll horizontal en la matriz de viewports del `DESIGN-MANIFEST.json` (360×800 hasta 1920×1080).
- Sin `any`/JSDoc types estrictos, funciones ≤20 líneas, JSDoc en cada módulo nuevo.

## Criterios de Aceptación
- [x] CA1: Los tokens de color del diseño están aplicados globalmente; captura visual en 1440×900 y 390×844 no muestra colores de la paleta antigua (`#0e1116`, `#2ecc71`) en ningún elemento.
- [x] CA2: El topnav muestra "DeepDeepCar" (no "Coche" ni "REVLINK") y el `conn-pill` cambia de estado visual cuando `#connection-status` cambia (test jsdom con el DOM mockeado).
- [x] CA3: El hero muestra "Seat Ibiza 6F" y "MQB A0" (no "BMW M4"), VIN/matrícula como `—`.
- [x] CA4: Las health cards de batería/refrigerante muestran el estado `nodata` visual, sin ningún valor numérico inventado — verificable con test unit sobre la función de render pura.
- [x] CA5: El botón "Borrar códigos DTC" está `disabled` con `title` explicativo (test jsdom).
- [x] CA6: Pulsar "Dispositivo conectado/Reconectar" invoca `connectDeviceTransport()` con el id del dispositivo activo (test unit con `api_client.js` mockeado) — no hay ningún `setTimeout` simulando la conexión.
- [ ] CA7: (manual) Sin scroll horizontal en los 9 viewports del `DESIGN-MANIFEST.json`. **Verificación manual del usuario en navegador real — pendiente.**
- [x] CA8: Ningún test existente (`#devices`, `#dashboard`, visor 3D) se rompe tras el cambio de paleta global.

## Restricciones Arquitectónicas
- Front puro (`public/js/`): CERO lógica de dominio, CERO llamadas nuevas al API que no existan ya en `api_client.js`.
- Reutilizar `VEHICLE_INFO`, `connectDeviceTransport`, el patrón `degradedVm`/estado `nodata` de SPEC 0014, y el flujo de alta de dispositivos de `#devices` — NO duplicar lógica.
- SRP: separar módulo de tokens/CSS, módulo de topnav (`js/views/topnav.js` o extensión de `home.js`), módulo de hero, módulo de quick-actions.

## Archivos Afectados (previsto)
- `packages/backend/public/css/app.css` (MODIFICADO — tokens)
- `packages/backend/public/index.html` (MODIFICADO — `<title>`, `<h1>`, topnav, sección `#home`, Google Fonts link)
- `packages/backend/public/js/views/home.js` (MODIFICADO/creado si no existe — hero, health cards, quick actions)
- `packages/backend/public/js/views/topnav.js` (NUEVO — perfil dropdown, conn-pill)
- `packages/backend/tests/unit/web_home_render.test.ts` (NUEVO/extendido)
- `packages/backend/tests/unit/web_topnav_render.test.ts` (NUEVO)

## Dependencias / orden
- Depende de: SPEC 0011 (`connectDeviceTransport`), SPEC 0012 (shell/jest jsdom), SPEC 0014 (patrón `nodata`), SPEC 0015 (`vehicle_info.js`).
- Bloquea: SPEC 0019, 0020, 0021 (todas heredan los tokens y el topnav de esta SPEC).

## Esfuerzo Estimado
- [X] M (1-2 días). Wall-clock agentes esperado: ~60-90 min nominal (~12-18 min real según calibración histórica del proyecto, CLAUDE.md §4.1).

## Notas de calibración prompt-score (autoevaluación)
- Claridad 8 · Especificidad 8 (contratos claros: qué componente reutiliza qué función existente) · Contexto 9 (reconciliación explícita de cada choque diseño-vs-dominio) · Accionabilidad 8 · Alcance 8 (M acotado, pantallas siguientes diferidas). **Score ≈ 8.2/10 → PASA.**
