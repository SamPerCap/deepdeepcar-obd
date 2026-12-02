# SPEC: Sistema de diseño Revlink + shell de navegación (mobile)

## Objetivo
Portar a `packages/mobile` (React Native/Expo) los tokens visuales y la estructura de shell que la SPEC 0018 ya llevó a la web (`packages/backend/public`) — paleta de color, tipografía, header con estado de conexión y menú, hero de vehículo con health cards, y quick actions — adaptados al paradigma nativo (StyleSheet en vez de CSS, header de `@react-navigation` en vez de topnav HTML, modal/action-sheet en vez de dropdown CSS), conectados a estado real, nunca simulado.

## Problema/Contexto
El usuario instaló hoy (2026-07-21) el primer APK con las nuevas pantallas (`DevicesScreen`, `DiagnosticProbeScreen`) y observó que la app "no tiene absolutamente ningún estilo" — `HomeScreen.tsx` (73 líneas) y `VehicleInfoCard.tsx` (62 líneas) son las pantallas originales del scaffold inicial (2026-07-02), con `StyleSheet` mínimo, sin ningún sistema de diseño. Mientras tanto, la web (`packages/backend/public`) ya tiene el sistema de diseño Revlink completo desde la SPEC 0018 (tokens `oklch()`, tipografía Orbitron/JetBrains Mono, topnav con pill de conexión y menú de perfil, hero con health cards en estado `nodata`, quick actions reales).

Tras la decisión del usuario de que DeepDeepCar es exclusivamente una app Android (`CLAUDE.md` header, 2026-07-21) — y la corrección posterior de que "no self-hosted web" significa portar el diseño a mobile, no descartarlo (`specs/ANDROID_MOBILE_ROADMAP.md` Fases 2-4, memoria `project_single_device_architecture`) — esta SPEC es el primer paso: el equivalente móvil de la SPEC 0018. No hay diseño nuevo que inventar; es un puerto de una feature ya completada y probada en producción (web), verificada en `packages/backend/public/css/app.css` y `packages/backend/public/js/views/topnav.js` (ambos leídos en detalle para esta SPEC, no supuestos).

**Paleta real a portar** (verificada en `packages/backend/public/css/app.css`, no la paleta original del mockup): tokens en `oklch()` — `--bg: oklch(13% 0.02 255)`, `--surface: oklch(18% 0.024 255)`, `--fg: oklch(93% 0.01 255)`, `--accent: oklch(78% 0.16 195)` (cian/teal — coincide con el icono de la app ya aportado por el usuario), `--success`/`--warn`/`--danger` análogos, tipografía `Orbitron` (display) + `JetBrains Mono` (datos numéricos) vía Google Fonts.

## Reconciliación de alcance (heredada de SPEC 0018, releída y confirmada aplicable a mobile)
- **Datos de vehículo**: `VEHICLE_INFO` real (Seat Ibiza 6F, MQB A0) — ya correcto en el `HomeScreen` actual, se mantiene.
- **Marca**: "DeepDeepCar", nunca "Coche" ni "REVLINK" (ya corregido en `app.json` hoy).
- **Health cards (batería, refrigerante motor)**: NO existe DID real para ninguna de las dos. Se muestran en estado **"Sin datos"** permanente — mismo criterio que 0018, nunca datos inventados. Si aparece un DID real vía descubrimiento (Fase 4 del roadmap), esta SPEC no necesita cambios.
- **Panel de alertas / borrar DTC**: no hay lectura/borrado de DTCs implementado (Modo 03/04 UDS). Panel en estado vacío permanente; botón "Borrar códigos DTC" deshabilitado con texto explicativo.
- **Quick action "Conectar/Reconectar"**: liga a la lógica real ya existente (`useConnection` hook, `useDeviceStore`), NUNCA un `setTimeout` simulado.
- **Quick action "Emparejar nuevo dispositivo"**: navega a `DevicesScreen` (ya construida y reachable desde hoy), reutiliza su flujo de escaneo real — no se duplica lógica de pairing.
- **Menú de navegación** (equivalente al dropdown de perfil web): enlaces reales a Home y Dispositivos (ya existen); enlaces a "Telemetría avanzada" y "Ajustes" son placeholders visibles pero sin pantalla destino todavía — se activan en Fases 3-4 del roadmap (SPECs futuras, no bloquean esta). Documentar explícitamente cuáles enlaces son reales y cuáles placeholder, mismo patrón que 0018 RF2.

## Requisitos Funcionales
- [x] RF1: Crear módulo de tokens de diseño (`packages/mobile/src/theme/tokens.ts`): constantes de color convertidas de `oklch()` a valores hex/rgb (React Native `StyleSheet` no soporta `oklch()` ni ninguna función de color CSS — conversión debe hacerse con una fórmula oklch→sRGB documentada y verificable, no aproximada a ojo; el Arquitecto debe persistir la tabla de conversión en el contrato para que Dev y Tests usen los mismos valores exactos), espaciado, radios, y referencias tipográficas.
- [x] RF2: Cargar las fuentes `Orbitron` (display) y `JetBrains Mono` (datos numéricos) vía `expo-font`/`@expo-google-fonts` (paquetes `@expo-google-fonts/orbitron` y `@expo-google-fonts/jetbrains-mono` — patrón estándar de Expo para Google Fonts sin gestionar binarios manualmente), con pantalla de carga (`useFonts` + `SplashScreen.preventAutoHideAsync()`, patrón Expo estándar) mientras cargan.
- [x] RF3: Header custom (equivalente al topnav web) sobre `HomeScreen`: marca "DeepDeepCar" + subtítulo, pill de estado de conexión ligado a `connectionStatus` real del store (3 estados visuales: conectado/conectando/desconectado — mismo mapeo que la web), botón de menú que abre un modal/action-sheet nativo con: Home (real), Dispositivos (real, navega a `DevicesScreen`), Telemetría avanzada (placeholder, sin destino aún), Ajustes (placeholder, sin destino aún), "Cerrar sesión" deshabilitado (no hay auth en este proyecto, igual que 0018).
- [x] RF4: Rediseño de `VehicleInfoCard` (hero): aplica los tokens nuevos, badge de estado de enlace ligado a conexión real (no timer simulado), layout adaptado a pantalla móvil (no es un rediseño 1:1 del hero web, que asume viewport ancho de escritorio).
- [x] RF5: Health cards (batería, refrigerante) en estado `nodata` permanente, con el patrón visual del diseño (barra vacía, etiqueta "Sin datos") — componente nuevo, no existe hoy en mobile.
- [x] RF6: Quick actions (3 botones/tarjetas): conectar/reconectar (real, vía `useConnection`), emparejar nuevo dispositivo (navega a `DevicesScreen`), borrar DTC (deshabilitado + texto explicativo).
- [x] RF7: Panel de alertas en estado vacío permanente ("Sin códigos activos. Todo en rango."), sin datos falsos.
- [ ] RF8 (menor prioridad, evaluar si entra en el tamaño M): efecto decorativo `scanlines` portado con `react-native-svg` (ya es dependencia existente) como overlay — **DIFERIDO: ver §9 del contrato**. No bloquea esta SPEC; trabajo pendiente para SPEC de pulido posterior.

## Requisitos No-Funcionales
- No romper ningún test mobile existente (116 tests hoy: SPECs 0002, 0006, 0007, 0008, 0009, 0024).
- Mismo patrón ya establecido en el proyecto: componentes de presentación puros, testeables con `@testing-library/react-native`, sin lógica de dominio nueva (front puro, reutiliza `useDeviceStore`/`useConnection` ya existentes).
- Sin `any`, funciones ≤20 líneas, tipos estrictos (mismo estándar que el resto de `packages/mobile`).
- Portrait-only (ya es la orientación fija declarada en `app.json`) — no se requiere matriz de viewports como en la web, pero sí verificar que no hay overflow/recorte en una pantalla de teléfono típica (390×844 aprox.) y una tablet pequeña (768×1024 aprox.).

## Criterios de Aceptación
- [x] CA1: Los tokens de color nuevos están aplicados en `HomeScreen`/`VehicleInfoCard`; ningún color hardcodeado de la paleta antigua (`#2f6fed`, `#e8f0fe`, etc. de `DevicesScreen.tsx`/`HomeScreen.tsx` actuales) sobrevive en las pantallas tocadas por esta SPEC — test de snapshot o lectura de estilos computados.
- [x] CA2: El header muestra "DeepDeepCar" y el pill de conexión cambia de estado visual cuando `connectionStatus` cambia en el store (test con `@testing-library/react-native`, store mockeado en los 3 estados).
- [x] CA3: El hero muestra "Seat Ibiza 6F"/"MQB A0" (ya correcto, verificar que sobrevive el rediseño).
- [x] CA4: Las health cards de batería/refrigerante muestran estado `nodata` visual, sin ningún valor numérico — test unit sobre el componente puro.
- [x] CA5: El botón "Borrar códigos DTC" está deshabilitado (`disabled`/`accessibilityState.disabled`) con texto explicativo visible o accesible.
- [x] CA6: Pulsar "Conectar/Reconectar" invoca la función real de `useConnection` (mock verificado en test) — no hay ningún `setTimeout` simulando la conexión.
- [x] CA7: El menú del header muestra los 4 enlaces + "Cerrar sesión" deshabilitado; pulsar "Dispositivos" navega a `DevicesScreen` (test con navegación mockeada, mismo patrón que `HomeScreen.test.tsx` ya usa hoy para los botones añadidos en SPEC 0024).
- [x] CA8: Ningún test existente se rompe tras el cambio (116/116 + los nuevos de esta SPEC, todos verdes).
- [ ] CA9 (manual): sin overflow/recorte visual en el emulador o dispositivo real a 390×844 y 768×1024 — **verificación manual del usuario, no bloquea esta SPEC**.

## Restricciones Arquitectónicas
- Cero lógica de dominio nueva: los componentes de esta SPEC son presentación pura, reutilizan `useDeviceStore`/`useConnection`/`ble_scanner` ya existentes, no llaman a BLE/UDS directamente.
- SRP: módulo de tokens separado del módulo de header separado del módulo de hero/health-cards separado de quick-actions — mismo desglose por archivo que ya usa `packages/mobile/src/components/`.
- La tabla de conversión oklch→hex debe quedar persistida en el contrato del Arquitecto (patrón "contratos exactos" de este proyecto, `CLAUDE.md` §4.2) para que Tests y Dev trabajen sobre los mismos valores, no cada uno los recalcule.
- No se toca `packages/backend/public` (ese código sigue existiendo tal cual, es la referencia de diseño, no se modifica).

## Archivos Afectados (previsto)
- `packages/mobile/src/theme/tokens.ts` (NUEVO)
- `packages/mobile/src/components/AppHeader.tsx` (NUEVO — header + pill + menú)
- `packages/mobile/src/components/HealthCard.tsx` (NUEVO)
- `packages/mobile/src/components/VehicleInfoCard.tsx` (MODIFICADO — rediseño con tokens)
- `packages/mobile/src/screens/HomeScreen.tsx` (MODIFICADO — usa `AppHeader`, quick actions rediseñadas, health cards, panel de alertas)
- `packages/mobile/app.json` (posible — fuentes vía config plugin si `@expo-google-fonts` lo requiere)
- `packages/mobile/package.json` (NUEVAS deps: `@expo-google-fonts/orbitron`, `@expo-google-fonts/jetbrains-mono`, `expo-splash-screen` ya está añadida desde hoy)
- Tests correspondientes co-localizados (`*.test.tsx` junto a cada componente nuevo, patrón ya establecido en `packages/mobile`)

## Dependencias / orden
- Depende de: SPEC 0024 (transporte BLE — ya en `specs/active/`, no bloquea esto ya que esta SPEC es solo presentación), SPEC 0018 (referencia de diseño, completada).
- Bloquea: Fases 3-4 del roadmap (`specs/ANDROID_MOBILE_ROADMAP.md`) — grid de telemetría ancable, vista avanzada, pantalla de ajustes/discovery — todas heredan estos tokens y el header de esta SPEC, igual que 0019-0021 heredaron de 0018 en web.

## Esfuerzo Estimado
- [X] M (1-2 días). Wall-clock agentes esperado: ~60-90 min nominal (~12-18 min real según calibración histórica del proyecto, `CLAUDE.md` §4.1) — es un puerto de una feature ya diseñada y probada, el riesgo es de adaptación de plataforma (fuentes custom, conversión de color), no de diseño de producto.

## Notas de calibración prompt-score (autoevaluación)
- Claridad 9 (objetivo de una frase, puerto de una feature ya completada y verificada) · Especificidad 8 (paleta real citada con valores exactos, contratos claros de qué reutiliza cada componente) · Contexto 9 (verificado en código real: `app.css`, `topnav.js`, `HomeScreen.tsx` actual, no supuesto; incluye el motivo — feedback directo del usuario tras ver el APK) · Accionabilidad 8 (RF8 explícitamente marcado como negociable si el tamaño M no alcanza, evita bloqueo) · Alcance 8 (M acotado a tokens+shell+hero+quick-actions, igual que 0018 lo estuvo en web; Fases 3-4 explícitamente diferidas). **Score ≈ 8.4/10 → PASA.**
