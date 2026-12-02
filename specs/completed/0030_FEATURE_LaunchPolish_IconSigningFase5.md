# SPEC: Pulido de lanzamiento — icono con transparencia real + firma de producción (Fase 5)

## Objetivo
Cerrar los dos últimos pendientes de empaquetado del roadmap (`ANDROID_MOBILE_ROADMAP.md`, Fase 5): reemplazar el icono de la app (hoy con transparencia rota en las esquinas) por uno con canal alfa real, y resolver la firma de producción del APK (hoy firmado con el keystore de debug).

## Problema/Contexto
El build nativo ya funciona (`expo prebuild` + `gradlew assembleDebug`/`assembleRelease`, ambos verificados localmente, APK release generado y entregado al usuario). Quedan dos pendientes puramente de empaquetado, no de funcionalidad:

- **Icono**: commit `00527ff` ("Wire up the app icon") documenta que el PNG fuente (`docs/design/icons/app_icon.png`, copiado tal cual a `packages/mobile/assets/icons/icon.png`, ~1.14MB) es RGB colorType 2 con el patrón de "cuadros" (checkerboard) de transparencia **horneado como píxeles opacos**, no como alfa real — las esquinas del icono muestran ese patrón en vez de transparencia de verdad. Confirmado: no hay ninguna herramienta de procesamiento de imágenes (`sharp`/`jimp`/ImageMagick) disponible en este entorno/proyecto para reprocesar el asset mecánicamente, y "adivinar" qué píxeles deberían ser transparentes a partir de un PNG ya aplanado no es fiable — se necesita un asset fuente nuevo con canal alfa real, exportado correctamente desde la herramienta de diseño original.
- **Firma**: `android/app/build.gradle` confirma que `buildTypes.release.signingConfig` sigue apuntando a `signingConfigs.debug` (keystore de debug, contraseñas `android`/`androiddebugkey` por defecto) — válido para sideload personal, pero es una decisión consciente pendiente si la distribución alguna vez va más allá de eso (Play Store, distribución a terceros, actualizaciones firmadas de forma consistente entre builds).

## Reconciliación de alcance (dos decisiones del usuario, no dos tareas de código puro)
Esta SPEC tiene una estructura distinta a las anteriores: cada RF depende de una entrada o decisión del usuario que no se puede fabricar por agente. Se documenta así explícitamente en vez de fingir que es 100% orquestable sin intervención.

- **D1 — Icono**: requiere que el usuario aporte un PNG fuente nuevo con canal alfa real (exportado desde la herramienta de diseño original, no el archivo ya aplanado actual). Una vez aportado, el RF1 de abajo es mecánico y sí orquestable.
- **D2 — Firma de producción**: requiere que el usuario decida si (a) se queda con firma de debug indefinidamente (sideload personal, sin cambios), o (b) quiere un keystore de release real. Si es (b), RF2 es generarlo (`keytool`) y cablearlo — también mecánico una vez decidido.

## Requisitos Funcionales
- [x] RF1 (gated por D1) — **resuelto por decisión, sin cambio de código**: el usuario confirmó (2026-07-22) no disponer de un PNG fuente con alfa real, y verificó visualmente el icono actual en el launcher real: sin patrón de cuadros perceptible en las esquinas. Se decide no tocar `icon.png`. Queda como mejora cosmética diferida sin fecha (ver `ANDROID_MOBILE_ROADMAP.md` Fase 5).
- [x] RF2 (gated por D2) — **resuelto por decisión**: el usuario eligió quedarse con firma de debug indefinidamente (sideload personal). No se genera keystore de release; sin cambios en `build.gradle`/`gradle.properties`.
- [x] RF3: `specs/ANDROID_MOBILE_ROADMAP.md` actualizado — Fase 5 marcada como **CERRADA (2026-07-22)**, documentando ambas decisiones explícitamente como elección consciente, no como pendientes.

## Requisitos No-Funcionales
- El keystore de producción (si se genera) y sus contraseñas NUNCA se commitean al repositorio — es un secreto, vive fuera de git (gestor de contraseñas del usuario o almacenamiento seguro local), con solo su ruta/alias referenciados desde `gradle.properties` vía variables de entorno o un `keystore.properties` local explícitamente gitignored.
- Ningún cambio de este SPEC debe romper el build ya verificado (`expo prebuild` + `gradlew assembleDebug`/`assembleRelease` deben seguir produciendo un APK instalable tras estos cambios).

## Criterios de Aceptación
- [x] CA1 (D1): **Verificación manual del usuario, confirmada 2026-07-22** — icono revisado en el launcher real, esquinas limpias, sin patrón de cuadros perceptible. No se regeneró el APK (sin cambio de asset, nada que regenerar).
- [x] CA2 (D2): Usuario optó por quedarse en debug-signing — documentado explícitamente en el roadmap (Fase 5), sin CA pendiente.
- [x] CA3: N/A — no se generó ningún keystore de producción en este ciclo (D2 = debug-signing), por lo que no hay material sensible que pudiera haberse commiteado.
- [x] CA4: N/A — no hubo cambios de código/config en `packages/mobile` ni `android/` en este ciclo; el build previamente verificado (Fase 5, roadmap) no se ve afectado.

## Restricciones Arquitectónicas
- No afecta ninguna lógica de la app — cambios puramente de empaquetado/assets/configuración de build.
- El fichero de keystore de producción, si se genera, se trata como secreto de entorno, nunca como artefacto versionado.

## Archivos Afectados (real)
- `specs/ANDROID_MOBILE_ROADMAP.md` (MODIFICADO — cierre de Fase 5, ambas decisiones documentadas)
- `specs/completed/0030_FEATURE_LaunchPolish_IconSigningFase5.md` (este archivo, movido de `backlog/`)
- Ningún archivo de `packages/mobile` tocado — RF1/RF2 se resolvieron por decisión del usuario, no por cambio de código (ver Retrospective).

## Dependencias / orden
- No depende de ninguna SPEC de código (0028/0029) — es empaquetado, ortogonal a la funcionalidad.
- Bloqueada por las decisiones D1/D2 del usuario — no orquestable "a ciegas": antes de `/orchestrate-feature` en esta SPEC, resolver D1 (aportar el asset) y D2 (decidir firma) en una conversación previa.

## Esfuerzo Estimado
- [X] S (horas), condicionado a que D1/D2 ya estén resueltas antes de empezar — si no lo están, el "esfuerzo" real es la conversación de decisión, no el código.

## Notas de calibración prompt-score (autoevaluación)
- Claridad 8 (objetivo claro, aunque depende de decisiones externas — declarado explícitamente, no oculto) · Especificidad 8 (comandos exactos, rutas exactas, criterio de verificación exacto para el icono) · Contexto 9 (verificado: contenido exacto del commit que dejó el icono roto, estado exacto de la firma actual) · Accionabilidad 6 (el punto más débil: dos RFs están genuinamente bloqueados por insumos que el agente no puede generar — esto es honesto, no un fallo de la SPEC, pero reduce la accionabilidad inmediata) · Alcance 8 (S bien acotado, dos pendientes concretos, nada más). **Score ≈ 7.8/10 → PASA**, con la salvedad explícita de que RF1/RF2 requieren D1/D2 resueltas antes de orquestar — no es una SPEC "lista para correr" como las demás del backlog, es la única que necesita una conversación previa.

## Retrospective
Esta SPEC no se orquestó con los 5 agentes — la propia SPEC se auto-marcaba como "no orquestable a ciegas" (Dependencias/orden) porque RF1/RF2 dependían de decisiones D1/D2 que solo el usuario puede tomar. El ciclo real fue:
1. `/orchestrate-feature 0030` disparó primero el Paso -1 (sanity check) y la lectura de la SPEC, que confirmó el gate explícito.
2. Se resolvieron D1/D2 en conversación directa con el usuario (`AskUserQuestion`), incluyendo una aclaración intermedia del usuario sobre qué icono/superficie cubre el asset (respondida verificando `app.json`) y una verificación visual directa del icono en el launcher real (el usuario confirmó que no se aprecia el patrón de cuadros).
3. Con ambas decisiones resueltas — y ninguna implicando cambio de código — no había arquitectura/tests/dev/review que orquestar; solo quedaba RF3 (documentación), hecho directamente sin sub-agentes.
**Lección para el proceso**: cuando una SPEC declara explícitamente un gate de decisión de usuario y ambas decisiones resuelven a "no-op de código", el orquestador debe reconocer que el ciclo de 5 agentes no aplica en absoluto — forzarlo habría sido puro ruido (Arquitecto/Tests/Dev/Review sin superficie de código que tocar). Este patrón (SPEC "de decisión" que cierra sin tocar código) es distinto del ya documentado en `docs/LESSONS.md §8` (spike parcial que sí orquesta el núcleo determinista); aquí no hay núcleo determinista en absoluto una vez tomada la decisión.
