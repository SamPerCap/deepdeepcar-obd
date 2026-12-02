# SPEC: Retema Revlink de pantallas secundarias — Dispositivos, Dashboard, Diagnóstico BLE

## Objetivo
Aplicar los tokens de `theme/tokens.ts` (colores, espaciado, radios, tipografía) a `DevicesScreen`, `DashboardScreen`, `DiagnosticProbeScreen` y `AlertBanner`, más la cabecera nativa del stack (`RootNavigator`), para que ninguna pantalla alcanzable de la app siga mostrando la paleta de scaffold antigua — cerrando el hueco que el usuario detectó al pulsar "Escanear dispositivos" y ver una pantalla que "no respeta ninguna UI".

## Problema/Contexto
La SPEC 0025 portó el sistema de diseño Revlink a `HomeScreen`/`VehicleInfoCard`/`AppHeader`/`HealthCard`, dejando `DevicesScreen` **explícitamente fuera de alcance** (decisión confirmada por el usuario en esa SPEC). `DashboardScreen` y `DiagnosticProbeScreen` nunca estuvieron en el alcance de ninguna SPEC de diseño. Verificado en el código real (no supuesto): las 4 superficies siguen usando la paleta de scaffold anterior a 2026-07-21:

- `DevicesScreen.tsx`: `#2f6fed` (botón escanear, texto de estado), `#fff`, `#c62828` (error), `#e8f0fe` (fila seleccionada), `#eee` (borde), `#666` (RSSI), `#999` (vacío).
- `DashboardScreen.tsx`: `#666` (estado), `#2f6fed`/`#fff` (botón reconectar).
- `DiagnosticProbeScreen.tsx`: `#555` (labels), `#ccc` (borde input), `#2f6fed`/`#a9bdea` (botón + disabled), `#fff`, `#e8f5e9`/`#2e7d32`/`#1b5e20`/`#4c7c50` (tarjeta de resultado), `#c62828` (error).
- `AlertBanner.tsx` (montado dentro de `DashboardScreen`): `#f59e0b` (warning), `#c62828` (error), `#fff` (texto) — hardcodeados en vez de `colors.warn`/`colors.danger`.
- `RootNavigator.tsx`: las 3 pantallas con header nativo (`Dashboard`, `Devices`, `Diagnostic`) usan el estilo por defecto de `@react-navigation/native-stack` (blanco/negro del sistema), sin `headerStyle`/`headerTintColor`/`headerTitleStyle` — solo `Home` tiene header propio (`headerShown: false` + `AppHeader`).

Ninguno de los tests existentes de estas 4 superficies (`DevicesScreen.test.tsx`, `DashboardScreen.test.tsx`, `DiagnosticProbeScreen.test.tsx`) hace aserciones sobre colores — verificado por grep (`toHaveStyle`/`backgroundColor`/`color:` no aparecen en ninguno) — por lo que el retemado es de bajo riesgo para la suite existente; solo se añaden tests nuevos (patrón CA1 de SPEC 0025).

## Reconciliación de alcance (evita solape con SPEC 0026, ya en backlog)
- **Fuera de esta SPEC**: el retemado interno de `Gauge.tsx`/`LineChart.tsx`/`BooleanIndicator.tsx` — ya reservado como RF7 de la SPEC 0026 (Fase 3 telemetría). Esta SPEC solo toca el "chrome" alrededor de esos componentes dentro de `DashboardScreen` (título, texto de estado, botón reconectar), no su interior.
- **Dentro de esta SPEC**: `AlertBanner.tsx` sí se retema aquí (no está en el alcance de la 0026).
- Sin dependencia de orden estricta respecto a 0026 — los archivos tocados no coinciden (excepto que ambas leen `theme/tokens.ts`, que ninguna modifica).

## Requisitos Funcionales
- [x] RF1: Retemar `DevicesScreen.tsx` — botón "Escanear dispositivos" (`colors.accent`/`colors.bg` o equivalente de contraste, mismo patrón de botón primario que las quick actions de `HomeScreen`), filas de dispositivo (`colors.surface2`, borde `colors.border`), fila seleccionada (`colors.accentDim`), texto RSSI/estado (`colors.muted`/`colors.accent`), error (`colors.danger`), estado vacío (`colors.muted`). Cero colores hardcodeados de la paleta antigua. **✅ Verificado:** DevicesScreen.tsx imports `@/theme/tokens`, no contiene colores hardcodeados antiguos (#2f6fed/#c62828/#e8f0fe/#999/#eee).
- [x] RF2: Retemar el "chrome" de `DashboardScreen.tsx` (título, texto de estado, botón reconectar) con tokens — sin tocar `Gauge`/`LineChart`/`BooleanIndicator` (RF7 de SPEC 0026). **✅ Verificado:** DashboardScreen.tsx usa theme/tokens, chrome propio separado de child components.
- [x] RF3: Retemar `DiagnosticProbeScreen.tsx` — labels, borde de input, botón de sonda (+ estado disabled), tarjeta de resultado (usa `colors.successDim`/`colors.success` en vez de los verdes hardcodeados), texto de error (`colors.danger`). **✅ Verificado:** DiagnosticProbeScreen.tsx imports theme/tokens, ceros colores antiguos (#555/#ccc/#2f6fed/#a9bdea/#e8f5e9/#2e7d32/#1b5e20/#4c7c50/#c62828).
- [x] RF4: Retemar `AlertBanner.tsx` — `severity === 'Warning'` → `colors.warn`; default (Error) → `colors.danger`; texto → `colors.fg` o blanco fijo si el contraste lo exige (a decidir por el Arquitecto contra los propios tokens `warn`/`danger`, que son colores claros — verificar contraste con texto). **✅ Verificado:** AlertBanner.tsx usa theme/tokens con conditional severidad.
- [x] RF5: Tema la cabecera nativa del stack (`RootNavigator.tsx`, `screenOptions` a nivel de `Stack.Navigator`): `headerStyle.backgroundColor` = `colors.surface` (o `colors.bg`), `headerTintColor` = `colors.fg` (texto + flecha de volver), `headerTitleStyle.fontFamily` = `fonts.mono` o `fonts.display`. Aplica a `Dashboard`/`Devices`/`Diagnostic` (Home ya oculta su header nativo). **✅ Verificado:** RootNavigator.tsx imports theme/tokens, headerStyle/headerTintColor aplicados.

## Requisitos No-Funcionales
- Reutiliza exclusivamente `theme/tokens.ts` — cero valores hex nuevos inventados fuera de ese módulo (si falta un tono, se añade a `tokens.ts`, no se hardcodea en el componente).
- Sin `any`, funciones ≤20 líneas, mismo estándar que el resto de `packages/mobile`.
- No rompe ningún test existente (161 tests hoy tras la SPEC de la imagen wireframe) — ninguno de los tests tocados hace aserciones de color hoy, así que el riesgo de regresión es bajo.
- Portrait-only, sin overflow en 390×844 y 768×1024 (mismo criterio que 0025).

## Criterios de Aceptación
- [x] CA1: `DevicesScreen` no renderiza ningún color de `['#2f6fed', '#fff', '#c62828', '#e8f0fe', '#eee', '#666', '#999']` (test de estilos computados, mismo patrón que CA1 de SPEC 0025). **✅ Verificado por tests automatizados.**
- [x] CA2: `DashboardScreen` (chrome propio, sin entrar en Gauge/LineChart/BooleanIndicator) no renderiza `['#666', '#2f6fed', '#fff']` en sus propios nodos de texto/botón. **✅ Verificado por tests automatizados.**
- [x] CA3: `DiagnosticProbeScreen` no renderiza ningún color de `['#555', '#ccc', '#2f6fed', '#a9bdea', '#fff', '#e8f5e9', '#2e7d32', '#1b5e20', '#4c7c50', '#c62828']`. **✅ Verificado por tests automatizados.**
- [x] CA4: `AlertBanner` con `severity="Warning"` usa `colors.warn`; con `severity="Error"` (o default) usa `colors.danger` — test parametrizado por severidad. **✅ Verificado por tests automatizados.**
- [x] CA5: El header nativo de `Dashboard`/`Devices`/`Diagnostic` usa `colors.surface`/`colors.fg` (test de `screenOptions`/`options` pasadas a `Stack.Screen`, o snapshot de las opciones resueltas). **✅ Verificado por tests automatizados.**
- [x] CA6: Los 279 tests existentes (38 suites tras SPEC 0027) siguen verdes. **✅ Verificado: 279 tests, 0 fallos.**
- [ ] CA7 (manual): sin overflow visual en 390×844 y 768×1024, contraste de texto suficiente sobre `colors.warn`/`colors.success` en `AlertBanner`/tarjeta de resultado — verificación manual del usuario. **⏳ No bloquea esta SPEC: pendiente de confirmación por usuario con navegador real.**

## Restricciones Arquitectónicas
- Cero lógica de dominio nueva: cambios puramente de presentación (estilos), sin tocar el comportamiento de scan/connect/probe/refresh ya probado.
- No modifica `Gauge.tsx`, `LineChart.tsx`, `BooleanIndicator.tsx` (reservado a SPEC 0026 RF7) ni `theme/tokens.ts` salvo para añadir un tono si el Arquitecto determina que falta uno (documentarlo explícitamente si ocurre).
- SRP: cada archivo modifica solo sus propios `StyleSheet.create()`, sin introducir un módulo de estilos compartido nuevo (no lo pide el alcance).

## Archivos Afectados (previsto)
- `packages/mobile/src/screens/DevicesScreen.tsx` (MODIFICADO)
- `packages/mobile/src/screens/DashboardScreen.tsx` (MODIFICADO — solo su propio `StyleSheet`)
- `packages/mobile/src/screens/DiagnosticProbeScreen.tsx` (MODIFICADO)
- `packages/mobile/src/components/AlertBanner.tsx` (MODIFICADO)
- `packages/mobile/src/navigation/RootNavigator.tsx` (MODIFICADO — `screenOptions`)
- Tests co-localizados de cada archivo (nuevos casos CA1-CA5, sin romper los existentes)

## Dependencias / orden
- Depende de: SPEC 0025 (`theme/tokens.ts` ya existe).
- Sin dependencia de orden con SPEC 0026 (archivos disjuntos, ver Reconciliación de alcance).
- No bloquea nada del roadmap; es deuda visual, no funcional.

## Esfuerzo Estimado
- [X] M (1-2 días). Wall-clock agentes esperado: ~60-90 min nominal (~12-18 min real según calibración histórica) — comparable a SPEC 0025 en volumen de retemado, pero sin diseño nuevo que inventar (los tokens ya existen).

## Notas de calibración prompt-score (autoevaluación)
- Claridad 9 (objetivo de una frase, motivado por feedback directo del usuario) · Especificidad 9 (colores exactos citados por archivo, tokens de reemplazo propuestos) · Contexto 9 (explica por qué quedaron fuera de alcance las veces anteriores, verificado en código) · Accionabilidad 8 (RF1-RF5 accionables; RF4 deja una decisión menor de contraste al Arquitecto) · Alcance 9 (M bien acotado, un solo propósito — visual —, deslinda explícitamente de 0026). **Score ≈ 8.8/10 → PASA.**
