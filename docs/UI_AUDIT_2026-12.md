# Auditoría de UI — 2026-12-01 (fase 1 del lavado de cara)

Fuentes de criterio, leídas sin instalar nada: `emilkowalski/skills` (`emil-design-eng`, `animate-expo`) e `impeccable` (`audit.native.md`, `android.md`). Solo se aplican las reglas válidas en Android nativo.

**Método:** grep y lectura estática de `packages/mobile/src` (pantallas, componentes, tokens). **Sin verificación visual**: no hay capturas de emulador ni de dispositivo. Todo lo que trata del aspecto real se marca (sin verificar).

Prioridades: P0 bloquea · P1 importante · P2 mejora · P3 pulido.

## Puntos fuertes (no tocar)

- Contraste garantizado por test (`theme/tokens.test.ts`), escala tipográfica y spacing con saltos comprobados (UI paso 7).
- Estado = palabra + icono + color (U6). No hay puntos de color sin texto.
- Cambio de pestaña sin animación (`RootNavigator.tsx:TAB_OPTIONS animation: 'none'`), como recomienda Emil para acciones de más de 100 veces al día.
- Una sola familia de iconos (Ionicons), insets con `react-native-safe-area-context`, listas virtualizadas en En vivo (P1-16).
- Modal con `fade` (`ThemedDialog`) y vibración en alertas.

## Hallazgos

| # | P | Hallazgo | Evidencia | Propuesta |
|---|---|----------|-----------|-----------|
| 1 | P1 | **Ningún botón da feedback al pulsar.** 49 `<Pressable>`, 0 estilos `pressed`, 0 `android_ripple`. Al tocar no pasa nada visible hasta que llega la acción. | `grep "pressed\|android_ripple" src` = 0 | Un primitivo `ui/PressableScale` (o `Button`): opacidad/escala 0,97 en 100-150 ms al press-in y ripple de Android en filas de lista. Sustituir los 49 usos de forma progresiva. |
| 2 | P1 | **41 `fontSize` literales fuera de `typography`** en 11 archivos. Algunos están por debajo de la escala (10, 11, 12, 13), lo que contradice P1-13 (cuerpo >= 16). | `VehicleInfoCard.tsx:161` (10), `HealthCard.tsx:98` (11), `TelemetryWidgetCard.tsx:113` (12), `ThemedDialog.tsx:112` (13)… | Mapear cada uno a un rol de `typography`. Añadir un test que prohíba `fontSize: <número>` fuera de `tokens.ts`, como ya se hace con los colores. |
| 3 | P1 | **Etiquetas de accesibilidad incompletas.** `DevicesScreen` tiene 5 pulsables y 1 rol/etiqueta; `DiagnosticProbeScreen` tiene 1 y 0. | conteo por archivo | `accessibilityRole="button"` y etiqueta en todos. Va incluido en el primitivo del #1. |
| 4 | P2 | **Áreas táctiles sin garantizar.** `touch.minTarget` se usa en 20 sitios, pero hay 49 pulsables y 0 `hitSlop`. | grep | El primitivo del #1 aplica `minHeight: touch.minTarget` y usa `hitSlop` para iconos pequeños sin agrandarlos. |
| 5 | P2 | **Aparición brusca de contenido.** No hay ninguna animación de entrada (0 usos de `Animated`/`LayoutAnimation`): tarjetas de lectura, resultado del chequeo, banner de alerta y etapas de conexión aparecen de golpe. | grep | Fade y desplazamiento de 8 px en 200-250 ms con ease-out (`cubic-bezier(0.23,1,0.32,1)`), salida más rápida (≈150 ms). Solo en eventos poco frecuentes: banner, resultado del chequeo, etapas. Nunca en lecturas en vivo que cambian cada segundo. |
| 6 | P2 | **No se respeta «Quitar animaciones» del sistema.** No hay `isReduceMotionEnabled`. | grep = 0 | Hook `useReducedMotion` (`AccessibilityInfo`). Con la opción activa, solo opacidad y nada de desplazamiento. Es obligatorio si se hace el #5. |
| 7 | P2 | **Escalado de fuente del sistema no revisado.** No hay `maxFontSizeMultiplier` y los valores grandes de Orbitron (24-48) pueden desbordar las tarjetas con la fuente al 130 %. | grep = 0; (sin verificar visualmente) | Probar con `adb shell settings put system font_scale 1.3` y limitar el multiplicador solo en los valores numéricos grandes. |
| 8 | P3 | **Hápticos sin semántica.** Solo se usa `Vibration.vibrate(ms)` para alertas y arranque. Las acciones con resultado (DTC leídos, chequeo terminado) no dan ninguna confirmación táctil. | `useAlertMonitor.ts:43`, `useHealthCheck.ts:108` | Opcional: `expo-haptics` (dependencia de Expo, sin código nativo propio) para éxito/error. Siempre como complemento del feedback visual. Requiere tu visto bueno por ser una dependencia nueva. |
| 9 | P3 | **Estados de carga con `ActivityIndicator` suelto** (4 archivos) frente a estados vacíos o de error, cada uno con su estilo. | grep | Componente `ui/StateView` (cargando / vacío / error + acción) para homogeneizar. |
| 10 | P3 | **Atrás predictivo y edge-to-edge** de Android 14+. | (sin verificar) | Comprobar en dispositivo. Depende de la SPEC 0055 (Expo upgrade). |

## Lo que se descarta explícitamente

- Reanimated y gestos: no hay arrastres ni hojas deslizantes que lo justifiquen. La API `Animated` con `useNativeDriver` basta para opacidad y transformaciones.
- Animar pestañas, scroll, interruptores de Ajustes o valores en vivo.
- Las 62 reglas deterministas de Impeccable (son para HTML/CSS) y cualquier cambio de paleta o tipografía: Revlink se mantiene.

## Propuesta de fase 2 (pasos commiteables)

Estado 2026-12-01: pasos 1-5 hechos. Paso 5 en emulador (API 34, ddc34): fuente al 130 % -> corregidos el solape de la píldora en VehicleInfoCard y el corte de «Diagnóstico» en la barra (tope 1,15); «Quitar animaciones» sin errores; atrás por gesto desde el borde vuelve bien. Paso 6 hecho: `expo-haptics` (éxito/error en lecturas y chequeo; comprobado en `dumpsys vibrator_manager` del emulador). Pendiente: la sensación de pulsación/entrada en móvil real (verificación manual del usuario).

1. `ui/PressableScale` + migración de los 49 pulsables (#1, #3, #4).
2. Tipografía: literales → tokens + test de prohibición (#2).
3. `useReducedMotion` + animaciones de entrada en banner, chequeo y etapas (#5, #6).
4. `StateView` (#9).
5. Revisión en dispositivo: fuente al 130 %, atrás predictivo y sensación de las animaciones (#7, #10). **Verificación manual del usuario.**
6. Opcional: hápticos (#8).
