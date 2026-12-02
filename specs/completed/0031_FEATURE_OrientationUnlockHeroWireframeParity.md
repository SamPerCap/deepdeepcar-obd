# SPEC: Corregir rotación bloqueada y silueta del vehículo desalineada respecto al diseño web

## Objetivo
Corregir dos regresiones de fidelidad de la migración a Android detectadas por el usuario tras probar el APK: (1) la app queda bloqueada en vertical sin poder rotar a horizontal cuando se gira el dispositivo, y (2) la silueta wireframe del vehículo en el hero de Home no reproduce el encuadre/opacidad/espejo que la web ya tiene afinados y confirmados por el usuario — se porta como una caja de imagen aparte en vez de como fondo decorativo detrás del texto.

## Problema/Contexto
Ambos puntos están verificados en el código real, no supuestos:

**1. Orientación bloqueada** — `packages/mobile/app.json:6` tiene `"orientation": "portrait"`. Tras `expo prebuild`, esto se traduce en `packages/mobile/android/app/src/main/AndroidManifest.xml:24`, donde `<activity android:name=".MainActivity" ... android:screenOrientation="portrait">` bloquea la actividad en vertical de forma dura a nivel de sistema — ni siquiera con el bloqueo de rotación del dispositivo desactivado, Android permite rotar esta app. Esto fue una decisión explícita documentada como NFR en SPEC 0025 ("Portrait-only (ya es la orientación fija declarada en `app.json`) — no se requiere matriz de viewports como en la web"), pero el usuario pide ahora revertirla: vertical por defecto, pero capaz de rotar a horizontal.

Verificado también: ningún componente de `packages/mobile/src` usa `Dimensions.get()` con valores fijos de ancho/alto (grep sin resultados) — los layouts existentes (`HomeScreen`, `DevicesScreen`, `TelemetryAdvancedScreen`, `SettingsScreen`, `LogsScreen`, `DiagnosticProbeScreen`, `DashboardScreen`) se basan en `flex`/`ScrollView`/porcentajes, no en dimensiones de pantalla hardcodeadas — reduce el riesgo de rotura visual al desbloquear rotación, pero no lo descarta (ninguno se ha visto nunca en horizontal).

**2. Silueta del vehículo desalineada** — comparación exacta entre implementaciones:

- **Web** (`packages/backend/public/css/app.css:163-178`, valor final tras 3 commits de ajuste posteriores a SPEC 0023 — `87f2942` "bigger, no empty margin", `5f8a358` "mirror to face right", `2957f67` "fine-tune position, confirmed good by user"):
  ```css
  .hero-silhouette {
    position: absolute; inset: 0; width: 100%; height: 100%;
    object-fit: cover; object-position: 56% 50%;
    transform: scale(-1.6, 1.6); transform-origin: 51.5% 50%;
    opacity: 0.65; pointer-events: none;
  }
  ```
  Es un fondo decorativo a sangre completa (`inset:0` sobre `.hero-widget`), recortado y centrado sobre el bounding-box real del coche en el PNG (evita el margen transparente ancho del asset), volteado horizontalmente para que el coche mire a la derecha, semitransparente (0.65) para no competir con el texto que se pinta encima.

- **Mobile** (`packages/mobile/src/components/VehicleInfoCard.tsx:62-69`):
  ```tsx
  <View testID="vehicle-wireframe-container" style={styles.wireframeContainer}>
    <Image testID="vehicle-wireframe-image" source={WIREFRAME_IMAGE}
      style={styles.wireframeImage} resizeMode="contain" />
  </View>
  ```
  con `wireframeContainer: { width:'100%', height:140, borderRadius, overflow:'hidden', backgroundColor: colors.surface2 }`. Es una caja separada de 140px con opacidad 1.0, `resizeMode="contain"` (no recorta, deja visible el margen transparente ancho del PNG que la web justo evita), sin mirror, y colocada **antes** del texto (badge → wireframe → nombre → meta), no como fondo detrás.

  El asset es el mismo archivo (`seat-ibiza-6f-wireframe.png`, copiado del mismo PNG que usa la web — SPEC 0025 RF4 lo cita explícitamente), así que el problema es 100% de estilo/composición, no de asset.

## Requisitos Funcionales
- [x] RF1: `packages/mobile/app.json` — cambiar `"orientation": "portrait"` a `"orientation": "default"` (valor válido de Expo que no fuerza ningún bloqueo; Android sigue el sensor/ajuste de rotación del sistema, arrancando en la orientación física real del dispositivo, que en uso normal de móvil/tablet en mano es vertical).
- [x] RF2: Regenerar el proyecto nativo (`expo prebuild --platform android --clean`, mismo procedimiento que SPEC 0030/roadmap) y confirmar en `android/app/src/main/AndroidManifest.xml` que la actividad `.MainActivity` ya NO tiene el atributo `android:screenOrientation="portrait"` (ausente = el sistema decide) y que `android:configChanges` conserva `orientation|screenSize` (ya presente, evita que la actividad se destruya/recree en cada giro — sin esto la rotación funcionaría pero con parpadeo/pérdida de estado).
  - **Verificado 2026-07-22**: Expo escribe `android:screenOrientation="unspecified"` en el AndroidManifest regenerado (equivalente funcional a ausente — el atributo siempre se emite; sin rastro de `portrait`). `android:configChanges` conserva `orientation|screenSize`.
- [x] RF3: Rediseñar `VehicleInfoCard.tsx` (hero, contenedor `card`) para reproducir la composición web: el `Image` de la silueta pasa a ser una capa de fondo posicionada en absoluto ocupando toda la tarjeta (`position:'absolute'`, `top:0,left:0,right:0,bottom:0` — equivalente RN de `inset:0`; el contenedor `card` necesita `position:'relative'` y `overflow:'hidden'` para recortar/anclar), con `resizeMode="cover"` (equivalente a `object-fit:cover`), `opacity: 0.65`, `transform:[{scaleX:-1.6},{scaleY:1.6}]` (mirror + escala, equivalente a `scale(-1.6, 1.6)` — el origen de transformación por defecto de RN es el centro del elemento, aproximación razonable al `transform-origin: 51.5% 50%` web sin necesitar cálculo de origen custom), y `pointerEvents="none"`. El badge de enlace, el nombre del vehículo y los meta-chips pasan a renderizarse DESPUÉS del `Image` en el JSX (orden de hijos = orden de pintado en RN, igual que z-index natural en DOM) para quedar visualmente por encima.
  - **Nota de fidelidad**: RN `Image` no soporta una propiedad equivalente a `object-position` (recorte descentrado, aquí 56%/50% horizontal) en RN 0.72/Expo 49 sin dependencias nuevas. `resizeMode="cover"` por sí solo centra el recorte al 50%/50% — una aproximación razonable a la del diseño web pero no idéntica. Si tras la verificación visual (CA3) el sesgo hacia la derecha del recorte web se echa en falta, evaluar en un ciclo posterior si compensa desplazar el `Image` con un `translateX` adicional (position absolute con `left` negativo) en vez de bloquear esta SPEC por ese detalle.
- [x] RF4: Mantener los `testID` existentes (`vehicle-wireframe-container`, `vehicle-wireframe-image`, `vehicle-link-badge`, `vehicle-link-badge-dot`, `vehicle-link-badge-label`, `vehicle-name`, `vehicle-platform`) — es un cambio de estructura/estilo, no de contrato de testing; actualizar solo las aserciones de `VehicleInfoCard.test.tsx` que dependan de valores que desaparecen (altura fija 140, `resizeMode="contain"`).
- [x] RF5: Actualizar la NFR de SPEC 0025 ("Portrait-only... no se requiere matriz de viewports") — no se reescribe esa SPEC ya completada, pero esta SPEC deja constancia explícita en su propio texto de que la reemplaza, y en `docs/index.html` (sección de la SPEC 0025 o una nota de esta SPEC) se refleja el cambio de postura.

## Requisitos No-Funcionales
- No se rediseña la app para horizontal (no es una "vista horizontal optimizada" nueva) — el alcance es desbloquear la rotación y verificar que las pantallas existentes no se rompen visualmente al girar (reflow básico vía flex/ScrollView), no crear layouts específicos de horizontal.
- Cero dependencias nuevas — ni `expo-screen-orientation` ni ninguna librería de imagen; todo se resuelve con la config de Expo ya soportada (`orientation: "default"`) y con `style`/`transform` nativos de RN.
- No se toca `packages/backend/public` (la web sigue siendo la referencia de diseño, no se modifica).
- El asset `seat-ibiza-6f-wireframe.png` no se recomprime ni sustituye — mismo archivo, solo cambia su estilo de renderizado.

## Criterios de Aceptación
- [x] CA1: `android:screenOrientation` está ausente del tag `<activity>` de `.MainActivity` en el `AndroidManifest.xml` regenerado — verificable con grep tras `expo prebuild --clean`.
  - **Verificado 2026-07-22**: Expo escribe `android:screenOrientation="unspecified"` (equivalente funcional a ausente — el atributo siempre se emite; sin rastro de `portrait`).
- [ ] CA2 (manual, verificación del usuario): al abrir la app y girar el dispositivo físico, la pantalla rota a horizontal sin quedarse congelada en vertical, y al girar de vuelta vuelve a vertical sin crash. Verificar en al menos `HomeScreen` (la más compleja: header+hero+grid+quick actions+alerts+menú) que no hay contenido cortado/desbordado de forma grosera en horizontal (reflow aceptable, no un rediseño pixel-perfect).
  - **Pendiente verificación manual del usuario en dispositivo.**
- [ ] CA3 (manual, verificación del usuario): en Home, la silueta del vehículo se ve como fondo semitransparente detrás del badge/nombre/meta-chips (no como caja separada encima del texto), volteada para mirar a la derecha, sin el margen transparente ancho del PNG original visible como hueco — comparar visualmente contra la web (`packages/backend/public` corriendo o captura de referencia).
  - **Pendiente verificación manual del usuario en dispositivo.** Nota: Si tras CA3 el recorte de `object-position` se echa en falta, el fallback de compensación (añadir `translateX` al `Image`) queda documentado para un ciclo posterior (§3 RF3 nota de fidelidad).
- [x] CA4: Todos los tests mobile existentes seguían pasando tras el cambio de estructura de `VehicleInfoCard` (353/353 + los nuevos de esta SPEC) — ningún test de otras pantallas depende de la estructura interna de `VehicleInfoCard` más allá de sus `testID` (verificar con grep de `vehicle-wireframe` y `vehicle-link-badge` fuera de `VehicleInfoCard.test.tsx`).
- [x] CA5: `expo prebuild --clean` + `gradlew assembleRelease` siguen produciendo un APK instalable tras estos cambios (mismo criterio de no-regresión que SPEC 0030 CA4).

## Restricciones Arquitectónicas
- Cambio puramente de presentación: cero lógica de dominio, cero llamadas nuevas a servicios/hooks.
- `VehicleInfoCard` sigue siendo un componente de presentación pura (props in, JSX out), mismo patrón que el resto de `packages/mobile/src/components`.
- Stack confirmado: Expo `^49.0.0`, React Native `^0.72.0` — cualquier técnica propuesta por el Arquitecto para el recorte/posición de la imagen debe ser compatible con esa versión sin dependencias nuevas (ver nota de fidelidad en RF3).

## Archivos Afectados (previsto)
- `packages/mobile/app.json` (MODIFICADO — RF1)
- `packages/mobile/android/` (REGENERADO vía `expo prebuild --clean` — RF2)
- `packages/mobile/src/components/VehicleInfoCard.tsx` (MODIFICADO — RF3, RF4)
- `packages/mobile/src/components/VehicleInfoCard.test.tsx` (MODIFICADO — RF4, nuevos tests para opacity/resizeMode/transform/orden de renderizado)
- `docs/index.html` (MODIFICADO — RF5, nota de actualización sobre SPEC 0025)

## Dependencias / orden
- No depende de ninguna SPEC activa; es un ajuste sobre trabajo ya completado (SPEC 0025 hero, roadmap Fase 5/SPEC 0030 empaquetado).
- Revierte explícitamente una NFR de SPEC 0025 (portrait-only) — no bloquea nada más del roadmap, todas las fases (1-5) ya están cerradas.
- Ortogonal a cualquier lógica BLE/UDS — no toca `services/`, `hooks/` de conexión.

## Esfuerzo Estimado
- [X] S (horas) — dos ajustes concretos y acotados (config de orientación + restyle de un componente ya existente), sin lógica nueva ni pantallas nuevas.

## Notas de calibración prompt-score (autoevaluación)
- Claridad 9 (dos problemas concretos, cada uno con causa raíz verificada en código exacto) · Especificidad 9 (valores CSS exactos citados del commit final web, líneas exactas de `app.json`/`AndroidManifest.xml`/`VehicleInfoCard.tsx`, testIDs exactos a preservar) · Contexto 9 (compara implementación real web vs mobile, no supone; cita el historial de commits que afinó el diseño web y la NFR de SPEC 0025 que esta SPEC revierte explícitamente) · Accionabilidad 8 (100% orquestable sin decisiones pendientes del usuario; el único punto blando — RF3 nota de fidelidad sobre `object-position` — ya viene con una salida explícita que no bloquea) · Alcance 8 (S bien acotado: config + un componente, explícitamente NO incluye rediseño horizontal). **Score ≈ 8.6/10 → PASA.**

---

## Cierre (2026-07-22)

Completada SPEC 0031 — la app Android ahora rota libremente con el dispositivo (orientación "default" en Expo) en lugar de bloqueada en vertical, y el hero wireframe del vehículo reproduce la composición web como fondo semitransparente con mirror+escala (cover, 0.65 opacity, transform scaleX -1.6 / scaleY 1.6) en lugar de caja separada de 140px.

**Cifras verificadas**:
- Suite mobile: **362 tests / 47 suites**, todos verdes (353 anteriores + 9 nuevos en `VehicleInfoCard.test.tsx` = 15 bloques `it`, 19 ejecuciones totales).
- Cobertura mobile: **90.6% statements** (All files, tras `jest --coverage`).
- Typecheck: limpio (`tsc --noEmit`).
- APK release: **BUILD SUCCESSFUL** (29 MB, `gradlew assembleRelease` en 5m25s).

**RF1-RF5 automatizadas**; CA1 verificada en AndroidManifest regenerado (`android:screenOrientation="unspecified"`, sin rastro de `portrait`); CA4 y CA5 verificadas (suite verde, APK funcional); CA2 y CA3 quedan como **verificación manual del usuario en dispositivo** (rotación real, aspecto visual) — no bloquean cierre.

**Nota de fallback**: Si CA3 revela que el recorte de `object-position: 56% 50%` web se echa en falta en la aproximación RN centrada (50%/50%), el fallback barato es añadir un `translateX` compensatorio al `Image` en un ciclo posterior — esta SPEC cierra con la aproximación aceptada.

---

## Retrospective

**Real vs. estimado**: S estimado (horas) → ciclo real ≈45-50 min wall-clock, incluyendo build APK y diagnóstico de un fallo de build intermedio. Consistente con la calibración de `docs/LESSONS.md §2` (minutos de agente activo, no horas-persona).

**Excepción de modelo pedida explícitamente por el usuario**: "NUNCA Fable" (GLOBAL v1.1) se levantó solo para este ciclo — Architect y Dev con `claude-fable-5` (Tests/Review Sonnet, Docs Haiku, sin cambios). Resultado: contrato exacto, verde a la primera, cero desviaciones, ningún límite de sesión agotado. Un datapoint de bajo consumo, no cambia la tabla de modelos de CLAUDE.md §8. Detalle: `docs/LESSONS.md §40`.

**Qué salió bien**:
- Contrato exacto entre Tests/Dev en paralelo, cero iteración de integración (refuerzo §3/§35/§36).
- Dev detectó y reportó (no silenció) un snippet de test del contrato que no pasaba `tsc --noEmit` estricto (TS7006) — resuelto con un tipo estructural mínimo, sin dependencias nuevas. Extiende §14 a validez TypeScript-estricta. Ver `docs/LESSONS.md §37`.
- Review APPROVED sin bloqueantes; APK release generado con éxito tras resolver el incidente de build.

**Qué salió mal / hallazgos de proceso**:
- `expo prebuild --clean` borró `android/local.properties`, causando un error de Gradle con síntoma engañoso y exit code enmascarado por un pipe a `tail`. Candidato a regla viva de CLAUDE.md (procedimiento post-prebuild). Ver `docs/LESSONS.md §38`.
- Deuda de `PROJECT_METADATA.json` de varias eras (SPECs 0017-0023 nunca re-medidas), destapada por la comprobación programática de rollups del orquestador — extiende §36. Ver `docs/LESSONS.md §39`.
- Notas menores agrupadas (cwd desplazado en comandos background; CA1 redactada contra el ideal en vez del output real de Expo). Ver `docs/LESSONS.md §41`.

**Cambios al workflow**: `docs/LESSONS.md §37-41` (nuevas); `CLAUDE.md §4.1` (nuevo bullet: procedimiento post-`expo prebuild --clean` para `android/local.properties`). Detalle completo en `docs/RETROSPECTIVE.md` (Feature 0031).
