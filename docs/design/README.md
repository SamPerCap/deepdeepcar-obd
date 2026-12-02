# Design assets

Design-source files for DeepDeepCar. These are the originals; when a feature
consumes one, the consuming SPEC copies it into the actual served/bundled
location (documented per-file below) rather than referencing this folder
directly, since `docs/` isn't shipped with the app or the backend.

## Contents

- **`icons/app_icon.png`** — app icon source (added 2026-07-21). Consumed by
  `packages/mobile/app.json` (`expo.icon`, `expo.android.adaptiveIcon.foregroundImage`)
  once copied into `packages/mobile/assets/`.
- **`Modelos/SeatIbiza6F.png`** — Seat Ibiza 6F wireframe (1536×1024, RGBA).
  Copied verbatim into `packages/backend/public/img/vehicles/seat-ibiza-6f-wireframe.png`
  by SPEC 0023. Referenced by path from `docs/index.html` and several completed
  SPECs — **do not rename or move**, only add alongside.
- **`0017_design.md`** — Architect's persisted design contract for SPEC 0017
  (diagnostic code discovery). Referenced by name from `docs/LESSONS.md` and
  `docs/RETROSPECTIVE.md` as a historical record — **do not rename or move**.
- **`Diseño-UI-telemetría-OBD/`** — standalone HTML/CSS/JS mockup of the
  telemetry UI (topnav, home hero, settings, advanced telemetry), the visual
  reference SPECs 0018/0021 built the real Revlink web UI from. Open
  `index.html` inside it directly in a browser to view. Referenced by path
  from completed SPECs 0018/0021 — **do not rename or move**.

## Adding new design assets

Loose files at the top level get lost easily — use a subfolder named for what
the asset is (`icons/`, `screenshots/`, etc.), even for a single file, so this
list stays accurate as more get added.
