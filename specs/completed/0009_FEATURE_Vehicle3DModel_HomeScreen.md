# SPEC: Vehicle 3D Model on Home Screen

## Objetivo
Sustituir el placeholder "Modelo 3D — próximamente" de la home (SPEC 0008) por un **modelo 3D real del vehículo** (Seat Ibiza FR) renderizado en el centro de la pantalla con auto-rotación suave, usando `expo-gl` + `expo-three`.

## Problema/Contexto
La SPEC 0008 dejó un placeholder en `VehicleInfoCard` reservando el hueco del 3D. El usuario quiere ver el modelo del coche en 3D en la home ("si se puede"). Se eligió el asset **[2022 Seat Ibiza FR — Ddiaz Design](https://sketchfab.com/3d-models/2022-seat-ibiza-fr-fec8626c9f0847fa900edfec200d82f9)**.

## Reconciliación con el dominio actual (Paso 1)
- **Dependencias NO instaladas**: `expo-gl`, `expo-three`, `three`, `expo-asset`. Son Expo-compatibles (SDK 49; `expo-gl` funciona en Expo Go), pero pesadas. El orquestador las instalará antes de orquestar (vía `corepack yarn install`, ver QUICK_REFERENCE).
- **Asset NO presente y NO descargable por el agente**: Sketchfab exige login para descargar → **prerequisito humano**: el usuario descarga el modelo como **glTF/GLB**, lo coloca en `packages/mobile/assets/models/seat_ibiza_fr.glb` y añade la atribución. Ver "Prerequisito" abajo.
- **Punto de integración**: `VehicleInfoCard` (SPEC 0008) tiene el placeholder `testID="vehicle-3d-placeholder"`. El 3D se monta ahí; si el asset falta o falla la carga, se conserva el placeholder (robustez/fallback).
- **Licencia CC-BY-NC**: uso personal OK; **requiere atribución visible** al autor; **no comercial**. La app debe mostrar el crédito "Modelo 3D: Ddiaz Design (CC BY-NC)".

## Estado del asset (RESUELTO por el usuario + orquestador, 2026-07-06)
- El usuario descargó el modelo y lo dejó en `Assets/2022_seat_ibiza_fr.glb` (raíz, 45.83 MB, GLB válido).
- El orquestador lo **optimizó con `gltf-transform optimize --compress meshopt --texture-size 512`**: **45.83 MB → 6.35 MB** (~7x, calidad intacta, geometría comprimida con meshopt) y lo colocó en **`packages/mobile/assets/models/seat_ibiza_fr.glb`** (dentro del paquete → Metro lo empaqueta).
- ⚠️ **El GLB usa compresión meshopt** → el `GLTFLoader` DEBE registrar el decoder: `loader.setMeshoptDecoder(MeshoptDecoder)` (import desde `three/examples/jsm/libs/meshopt_decoder.module.js`; viene dentro de `three`, sin dependencia extra). Sin el decoder, la carga falla → caería al fallback.
- El GLB original de 45 MB en `Assets/` (raíz) es redundante; se recomienda borrarlo o sacarlo del repo (no se empaqueta, pero pesa en git). No lo borra el agente sin confirmación.
- El código igualmente implementa **fallback** al placeholder de 0008 si la carga falla (robustez, CA3).

## Decisiones (recomendación; confirmar)
- **D1 — Render**: `expo-gl` (`GLView`) + `expo-three` (`Renderer`) + `three` (`Scene`, `PerspectiveCamera`, luces, `GLTFLoader` de `three/examples/jsm/loaders/GLTFLoader` cargado vía `expo-asset` + `expo-three`'s `loadAsync`/`THREE.TextureLoader`). Auto-rotación en el render loop (`requestAnimationFrame`).
- **D2 — Componente aislado**: nuevo `components/Vehicle3D.tsx` (encapsula GL/three), consumido por `VehicleInfoCard`. Si el 3D falla o el asset no existe → renderiza el placeholder actual (misma UI de 0008). Mantiene `VehicleInfoCard` simple.
- **D3 — Interacción**: solo auto-rotación en esta SPEC (sin gestos de rotación manual — se puede diferir a otra SPEC). Mantiene el alcance acotado.
- **D4 — Rendimiento**: usar el modelo low-poly; limitar DPR/tamaño del `GLView`; `dispose()` de geometrías/materiales/renderer en unmount (evitar fugas de GPU). Pausar el loop cuando la pantalla no está enfocada (opcional, si es trivial con React Navigation `useIsFocused`).

## Requisitos Funcionales
- [x] RF1: `Vehicle3D` carga `assets/models/seat_ibiza_fr.glb` y lo muestra centrado en un `GLView`.
- [x] RF2: El modelo auto-rota suavemente (loop de animación).
- [x] RF3: Iluminación básica (ambient + directional) para que el modelo se vea.
- [x] RF4: **Fallback**: si el asset no existe o la carga falla → placeholder de 0008 (sin crash).
- [x] RF5: Crédito de atribución visible: "Modelo 3D: Ddiaz Design (CC BY-NC)".
- [x] RF6: Limpieza de recursos GL en unmount (dispose).

## Requisitos No-Funcionales
- Robustez: cualquier fallo de GL/carga → fallback, nunca pantalla en blanco/crash.
- Rendimiento: objetivo interacción fluida en dispositivo medio (verificación manual, no test).
- Sencillez: 3D encapsulado en un solo componente; el resto de la home intacto.

## Criterios de Aceptación
- [ ] CA1: Con el asset presente, la home muestra el modelo 3D en el centro (verificación manual en Expo).
- [ ] CA2: El modelo auto-rota (verificación manual).
- [x] CA3: **Sin el asset** (estado actual del repo), la home muestra el placeholder y NO crashea (test smoke: `Vehicle3D` con carga fallida → placeholder).
- [x] CA4: El crédito de atribución es visible.
- [ ] CA5: (manual) sin fugas ni caída de FPS perceptible tras entrar/salir de la home varias veces.

## Restricciones Arquitectónicas
- Clean/SRP: `Vehicle3D.tsx` encapsula TODO lo de GL/three; `VehicleInfoCard` solo decide 3D-vs-placeholder. Sin `any` salvo la frontera inevitable con la API de `three`/`expo-gl` (documentar los casts).
- No romper 0008: `VehicleInfoCard` mantiene su `testID` y su placeholder como fallback; los 95 tests mobile siguen verdes.
- Funciones ≤20 líneas (extraer setup de escena/cámara/luces/loader en helpers).

## Archivos Afectados (previsto)
- `packages/mobile/package.json` — +`expo-gl`, `expo-three`, `three`, `expo-asset` (instaladas por el orquestador)
- `packages/mobile/assets/models/seat_ibiza_fr.glb` — **provisto por el usuario** (no lo crea el agente)
- `packages/mobile/src/components/Vehicle3D.tsx` (new) — GLView + three + loader + auto-rotate + dispose + fallback
- `packages/mobile/src/components/VehicleInfoCard.tsx` (modificar) — monta `Vehicle3D` en el hueco del placeholder (con fallback al placeholder actual)
- `packages/mobile/metro.config.js` (modificar/crear) — añadir `glb`/`gltf` (y texturas) a `assetExts` de Metro para que el bundler incluya el modelo
- `packages/mobile/src/lib/three_asset.ts` (new, opcional) — helper de carga del glb vía expo-asset/expo-three

## Tests Requeridos (ligeros — el 3D real es verificación manual)
- `Vehicle3D` smoke: con la carga del asset mockeada como fallida/ausente → renderiza el fallback (placeholder), no crashea (CA3). Mockear `expo-gl`/`expo-three`/`expo-asset` (módulos nativos) — el render GL real no se testea en jest.
- `VehicleInfoCard`: sigue mostrando el placeholder cuando `Vehicle3D` cae en fallback; regresión de 0008 verde.
- CA1/CA2/CA5 (render 3D, rotación, rendimiento) → **verificación manual del usuario en Expo** (no automatizable headless).

## Restricción de entorno
- Instalar deps con `corepack yarn install` (PowerShell; `yarn` no está en PATH — ver QUICK_REFERENCE).
- Metro debe reconocer `.glb` en `assetExts` o el asset no se empaqueta.

## Riesgos
- **Asset auth-gated**: sin el .glb del usuario, solo se puede validar el fallback (CA3). El 3D real (CA1/CA2) queda pendiente de que el usuario suba el archivo.
- **expo-gl en Expo Go vs dev build**: confirmar que la versión de expo-gl del SDK 49 renderiza en el runtime que use el usuario; si usa Expo Go y falla, puede requerir un dev build.
- **Tamaño del modelo**: si el glb es high-poly, el rendimiento móvil puede sufrir → preferir low-poly/decimado.

## Esfuerzo Estimado
- [X] M (posible L si el loader/Metro/optimización dan fricción)
- Wall-clock agentes esperado: ~60-120 min nominal; real probable menor (§4.1), PERO con incertidumbre alta por ser la 1ª integración GL/three del proyecto y depender de un asset externo.

## Retrospective — SPEC 0009

_(Feature más pesada del proyecto: 1ª integración 3D/GL. Retrospective inline (ahorro de agentes); Review también inline.)_

### Qué salió bien
- **Pipeline de asset**: el usuario bajó el GLB (44 MB); el orquestador lo optimizó con `gltf-transform optimize --compress meshopt --texture-size 512` → **45.83 → 6.35 MB (~7x)** manteniendo calidad. Decisivo para móvil.
- **Robustez CA3**: `Vehicle3D` con máquina loading/ready/error + try/catch total + `setMeshoptDecoder` + dispose con `?.` → nunca crashea; en jest queda en loading mostrando el placeholder de 0008 (los 95 tests previos verdes vía el fallback). Diseño del Arquitecto muy preciso (imports con `.js`, patrón onContextCreate) → Dev cero desviaciones funcionales.
- **Licencia gestionada**: modelo CC-BY-NC → atribución visible en la UI ("Modelo 3D: Ddiaz Design (CC BY-NC)"). Verificado en index.html.

### Qué salió mal / fricción (la notable de esta feature)
- **jest + módulos GL nativos/ESM**: el mock `__mocks__/expo-gl.js` NO bastó (con `roots: ['src']` el auto-mock de node_modules es poco fiable en monorepo). `expo-three` arrastra `@expo/browser-polyfill` (necesita DOM) y `three/examples/jsm/*.js` es ESM que rompe el transform. Solución que SÍ funcionó: **`moduleNameMapper` en jest.config.js** mapeando `expo-gl`/`expo-three`/`three`/`three/examples/jsm/*` a stubs inertes (nunca se ejecuta GL en jest). Costó 2-3 iteraciones de suite. Lección → QUICK_REFERENCE.
- **Tipos de `three`**: no hay `@types/three` y three 0.155 no trae tipos → hizo falta `src/types/three-shims.d.ts` (declaraciones laxas) + casts de frontera documentados. Deuda menor: instalar `@types/three` daría seguridad real de tipos (se difiere).
- **Verificación limitada**: CA1/CA2/CA5 (render real, rotación, rendimiento) NO se pueden validar headless → pendientes de verificación manual del usuario en Expo. Riesgo Expo Go vs dev build anotado.

### Precisión de estimación (8º datapoint)
- Estimado: M / ~60-120 min — Real: ~14 min de agentes (Architect ~3, Tests ~1.4, Dev ~7.5) + varias iteraciones del orquestador (optimización del asset + jest config + stubs). El trabajo de agentes encaja en el patrón; el "coste oculto" fue infra de test/asset, no los agentes.

### Patrones para skill reutilizable
- `expo-3d-glb-rendering` (en SKILLS.md): expo-gl + expo-three + three GLTFLoader con MeshoptDecoder, GLB optimizado con gltf-transform meshopt, componente con máquina de estados + fallback, y el patrón de stubs de jest (`moduleNameMapper`) para los módulos GL.

### Acción sobre CLAUDE.md / templates
- §4.1: 8º datapoint.
- QUICK_REFERENCE: mapear módulos GL a stubs vía `moduleNameMapper` (no `__mocks__`) cuando `roots` no incluye la raíz; pipeline de optimización de glb (meshopt).
- Deuda anotada: instalar `@types/three` (quitar los shims); **borrar el GLB original de 45 MB en `Assets/` (raíz)** — redundante, pesa en git (decisión del usuario).
- 🏁 Con 0009, el backlog vuelve a estar vacío (9/9 SPECs completadas).
