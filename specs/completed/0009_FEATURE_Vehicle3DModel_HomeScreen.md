# SPEC: Vehicle 3D Model on Home Screen

## Objective
Replace the "Modelo 3D — próximamente" (3D model — coming soon) placeholder on the home (SPEC 0008) with a **real 3D model of the vehicle** (Seat Ibiza FR) rendered in the center of the screen with smooth auto-rotation, using `expo-gl` + `expo-three`.

## Problem/Context
SPEC 0008 left a placeholder in `VehicleInfoCard` reserving the slot for the 3D. The user wants to see the car model in 3D on the home ("if possible"). The asset **[2022 Seat Ibiza FR — Ddiaz Design](https://sketchfab.com/3d-models/2022-seat-ibiza-fr-fec8626c9f0847fa900edfec200d82f9)** was chosen.

## Reconciliation with the current domain (Step 1)
- **Dependencies NOT installed**: `expo-gl`, `expo-three`, `three`, `expo-asset`. They are Expo-compatible (SDK 49; `expo-gl` works in Expo Go), but heavy. The orchestrator will install them before orchestrating (via `corepack yarn install`, see QUICK_REFERENCE).
- **Asset NOT present and NOT downloadable by the agent**: Sketchfab requires login to download → **human prerequisite**: the user downloads the model as **glTF/GLB**, places it at `packages/mobile/assets/models/seat_ibiza_fr.glb` and adds the attribution. See "Prerequisite" below.
- **Integration point**: `VehicleInfoCard` (SPEC 0008) has the placeholder `testID="vehicle-3d-placeholder"`. The 3D is mounted there; if the asset is missing or loading fails, the placeholder is kept (robustness/fallback).
- **CC-BY-NC license**: personal use OK; **requires visible attribution** to the author; **non-commercial**. The app must show the credit "Modelo 3D: Ddiaz Design (CC BY-NC)" (3D model: Ddiaz Design).

## Asset status (RESOLVED by the user + orchestrator, 2026-07-06)
- The user downloaded the model and left it at `Assets/2022_seat_ibiza_fr.glb` (root, 45.83 MB, valid GLB).
- The orchestrator **optimized it with `gltf-transform optimize --compress meshopt --texture-size 512`**: **45.83 MB → 6.35 MB** (~7x, quality intact, geometry compressed with meshopt) and placed it at **`packages/mobile/assets/models/seat_ibiza_fr.glb`** (inside the package → Metro bundles it).
- ⚠️ **The GLB uses meshopt compression** → the `GLTFLoader` MUST register the decoder: `loader.setMeshoptDecoder(MeshoptDecoder)` (import from `three/examples/jsm/libs/meshopt_decoder.module.js`; it ships inside `three`, no extra dependency). Without the decoder, loading fails → it would fall back to the fallback.
- The original 45 MB GLB in `Assets/` (root) is redundant; it is recommended to delete it or take it out of the repo (it is not bundled, but it weighs in git). The agent does not delete it without confirmation.
- The code still implements a **fallback** to the 0008 placeholder if loading fails (robustness, AC3).

## Decisions (recommendation; confirm)
- **D1 — Render**: `expo-gl` (`GLView`) + `expo-three` (`Renderer`) + `three` (`Scene`, `PerspectiveCamera`, lights, `GLTFLoader` from `three/examples/jsm/loaders/GLTFLoader` loaded via `expo-asset` + `expo-three`'s `loadAsync`/`THREE.TextureLoader`). Auto-rotation in the render loop (`requestAnimationFrame`).
- **D2 — Isolated component**: new `components/Vehicle3D.tsx` (encapsulates GL/three), consumed by `VehicleInfoCard`. If the 3D fails or the asset does not exist → it renders the current placeholder (same 0008 UI). Keeps `VehicleInfoCard` simple.
- **D3 — Interaction**: auto-rotation only in this SPEC (no manual rotation gestures — can be deferred to another SPEC). Keeps the scope bounded.
- **D4 — Performance**: use the low-poly model; limit the `GLView` DPR/size; `dispose()` geometries/materials/renderer on unmount (avoid GPU leaks). Pause the loop when the screen is not focused (optional, if trivial with React Navigation `useIsFocused`).

## Functional Requirements
- [x] FR1: `Vehicle3D` loads `assets/models/seat_ibiza_fr.glb` and shows it centered in a `GLView`.
- [x] FR2: The model auto-rotates smoothly (animation loop).
- [x] FR3: Basic lighting (ambient + directional) so the model is visible.
- [x] FR4: **Fallback**: if the asset does not exist or loading fails → 0008 placeholder (no crash).
- [x] FR5: Visible attribution credit: "Modelo 3D: Ddiaz Design (CC BY-NC)".
- [x] FR6: Cleanup of GL resources on unmount (dispose).

## Non-Functional Requirements
- Robustness: any GL/loading failure → fallback, never a blank screen/crash.
- Performance: smooth-interaction target on a mid-range device (manual verification, not a test).
- Simplicity: 3D encapsulated in a single component; the rest of the home intact.

## Acceptance Criteria
- [ ] AC1: With the asset present, the home shows the 3D model in the center (manual verification in Expo).
- [ ] AC2: The model auto-rotates (manual verification).
- [x] AC3: **Without the asset** (current repo state), the home shows the placeholder and does NOT crash (smoke test: `Vehicle3D` with failed loading → placeholder).
- [x] AC4: The attribution credit is visible.
- [ ] AC5: (manual) no leaks or perceptible FPS drop after entering/leaving the home several times.

## Architectural Constraints
- Clean/SRP: `Vehicle3D.tsx` encapsulates ALL of the GL/three; `VehicleInfoCard` only decides 3D-vs-placeholder. No `any` except the unavoidable boundary with the `three`/`expo-gl` API (document the casts).
- Do not break 0008: `VehicleInfoCard` keeps its `testID` and its placeholder as fallback; the 95 mobile tests stay green.
- Functions ≤20 lines (extract scene/camera/lights/loader setup into helpers).

## Affected Files (planned)
- `packages/mobile/package.json` — +`expo-gl`, `expo-three`, `three`, `expo-asset` (installed by the orchestrator)
- `packages/mobile/assets/models/seat_ibiza_fr.glb` — **provided by the user** (not created by the agent)
- `packages/mobile/src/components/Vehicle3D.tsx` (new) — GLView + three + loader + auto-rotate + dispose + fallback
- `packages/mobile/src/components/VehicleInfoCard.tsx` (modify) — mounts `Vehicle3D` in the placeholder slot (with fallback to the current placeholder)
- `packages/mobile/metro.config.js` (modify/create) — add `glb`/`gltf` (and textures) to Metro's `assetExts` so the bundler includes the model
- `packages/mobile/src/lib/three_asset.ts` (new, optional) — helper to load the glb via expo-asset/expo-three

## Required Tests (light — the real 3D is manual verification)
- `Vehicle3D` smoke: with the asset loading mocked as failed/absent → renders the fallback (placeholder), does not crash (AC3). Mock `expo-gl`/`expo-three`/`expo-asset` (native modules) — the real GL render is not tested in jest.
- `VehicleInfoCard`: still shows the placeholder when `Vehicle3D` falls back; 0008 regression green.
- AC1/AC2/AC5 (3D render, rotation, performance) → **manual user verification in Expo** (not automatable headless).

## Environment constraint
- Install deps with `corepack yarn install` (PowerShell; `yarn` is not in PATH — see QUICK_REFERENCE).
- Metro must recognize `.glb` in `assetExts` or the asset is not bundled.

## Risks
- **Auth-gated asset**: without the user's .glb, only the fallback can be validated (AC3). The real 3D (AC1/AC2) remains pending the user uploading the file.
- **expo-gl in Expo Go vs dev build**: confirm that the SDK 49 expo-gl version renders in the runtime the user uses; if they use Expo Go and it fails, a dev build may be required.
- **Model size**: if the glb is high-poly, mobile performance may suffer → prefer low-poly/decimated.

## Estimated Effort
- [X] M (possibly L if the loader/Metro/optimization cause friction)
- Expected agent wall-clock: ~60-120 min nominal; probable actual lower (§4.1), BUT with high uncertainty as it is the project's 1st GL/three integration and depends on an external asset.

## Retrospective — SPEC 0009

_(Heaviest feature of the project: 1st 3D/GL integration. Inline retrospective (agent savings); Review also inline.)_

### What went well
- **Asset pipeline**: the user downloaded the GLB (44 MB); the orchestrator optimized it with `gltf-transform optimize --compress meshopt --texture-size 512` → **45.83 → 6.35 MB (~7x)** while keeping quality. Decisive for mobile.
- **AC3 robustness**: `Vehicle3D` with a loading/ready/error state machine + full try/catch + `setMeshoptDecoder` + dispose with `?.` → never crashes; in jest it stays in loading showing the 0008 placeholder (the 95 previous tests green via the fallback). Very precise Architect design (imports with `.js`, onContextCreate pattern) → Dev zero functional deviations.
- **License managed**: CC-BY-NC model → visible attribution in the UI ("Modelo 3D: Ddiaz Design (CC BY-NC)"). Verified in index.html.

### What went wrong / friction (the notable one of this feature)
- **jest + native GL/ESM modules**: the `__mocks__/expo-gl.js` mock was NOT enough (with `roots: ['src']` the node_modules auto-mock is unreliable in a monorepo). `expo-three` drags in `@expo/browser-polyfill` (needs a DOM) and `three/examples/jsm/*.js` is ESM that breaks the transform. Solution that DID work: **`moduleNameMapper` in jest.config.js** mapping `expo-gl`/`expo-three`/`three`/`three/examples/jsm/*` to inert stubs (GL is never executed in jest). Cost 2-3 suite iterations. Lesson → QUICK_REFERENCE.
- **`three` types**: there is no `@types/three` and three 0.155 does not ship types → a `src/types/three-shims.d.ts` (loose declarations) + documented boundary casts were needed. Minor debt: installing `@types/three` would give real type safety (deferred).
- **Limited verification**: AC1/AC2/AC5 (real render, rotation, performance) CANNOT be validated headless → pending manual user verification in Expo. Expo Go vs dev build risk noted.

### Estimation accuracy (8th datapoint)
- Estimated: M / ~60-120 min — Actual: ~14 min of agents (Architect ~3, Tests ~1.4, Dev ~7.5) + several orchestrator iterations (asset optimization + jest config + stubs). The agent work fits the pattern; the "hidden cost" was test/asset infra, not the agents.

### Patterns for a reusable skill
- `expo-3d-glb-rendering` (in SKILLS.md): expo-gl + expo-three + three GLTFLoader with MeshoptDecoder, GLB optimized with gltf-transform meshopt, a component with a state machine + fallback, and the jest stubs pattern (`moduleNameMapper`) for the GL modules.

### Action on CLAUDE.md / templates
- §4.1: 8th datapoint.
- QUICK_REFERENCE: map GL modules to stubs via `moduleNameMapper` (not `__mocks__`) when `roots` does not include the root; glb optimization pipeline (meshopt).
- Debt noted: install `@types/three` (remove the shims); **delete the original 45 MB GLB in `Assets/` (root)** — redundant, weighs in git (user's decision).
- 🏁 With 0009, the backlog is empty again (9/9 SPECs completed).
