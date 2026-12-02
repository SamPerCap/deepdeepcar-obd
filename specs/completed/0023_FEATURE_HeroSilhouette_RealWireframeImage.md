# SPEC: Hero silhouette: replace the SVG placeholder with the real Seat Ibiza 6F wireframe

## Objective
Replace the hand-drawn decorative SVG silhouette (`HERO_SILHOUETTE_SVG`) in the Home hero with the real PNG wireframe image of the Seat Ibiza 6F supplied by the user, keeping the same visual behavior: a decorative element, with no data, positioned behind the hero text (title/meta/badge), with opacity and responsive cropping equivalent to the current ones.

## Problem/Context
The Home hero (`renderHero`, SPEC 0018) uses a generic hand-drawn SVG silhouette as a decorative background behind the vehicle title and its meta chips. The user has now supplied a real wireframe of the Seat Ibiza 6F at `docs/design/Modelos/SeatIbiza6F.png` (1536×1024, PNG with alpha channel) and wants it to replace that placeholder, occupying the same place and with the same role (background decoration, text on top).

Current state verified in the code:
- `home.js` defines `HERO_SILHOUETTE_SVG` (lines 32-38) and injects it as the first child of `.hero-widget` inside `renderHero()` (line 216).
- `app.css` (line 163) positions `.hero-silhouette` absolutely (`position:absolute; top:14px; right:-10px; width:82%; opacity:.85`) and hides it on mobile (`display:none` below 760px, line 884).
- `packages/backend/public/` currently serves no image directory (`css/`, `js/`, `index.html` are the only children); one has to be created and served as static (Express already serves all of `public/` via `express.static`, no configuration change).

## Functional Requirements
- [x] FR1: Copy `docs/design/Modelos/SeatIbiza6F.png` to a directory served statically by the backend (`packages/backend/public/img/vehicles/seat-ibiza-6f-wireframe.png`), without recompressing/re-encoding: the asset exactly as supplied by the user.
- [x] FR2: `renderHero()` (`home.js`) replaces `HERO_SILHOUETTE_SVG` with an `<img class="hero-silhouette" src="/img/vehicles/seat-ibiza-6f-wireframe.png" alt="" aria-hidden="true">`: same decorative role (no meaningful `alt`, `aria-hidden`), same insertion point (first child of `.hero-widget`, before `.hero-content`).
- [x] FR3: `app.css` adjusts `.hero-silhouette` for an `<img>` instead of an inline `<svg>`: keeps `position:absolute; opacity:.85` and the responsive hiding (`display:none` below 760px), but adjusts `width`/`object-fit`/position so the image (real aspect ratio ~3:2, transparent background) fits without distortion and without covering the text.
- [x] FR4: The hero text (`.hero-content`: eyebrow, title, meta chips) keeps rendering above the image without loss of contrast. If the current opacity (0.85) makes the wireframe compete visually with the text, it is lowered (indicative band 0.35-0.55, to be validated visually in AC4), keeping the image as background, never as the protagonist.

## Non-Functional Requirements
- Zero new dependencies (serving a static PNG is already supported by the `express.static` already used for `css/`/`js/`).
- Does not change any domain data (`VEHICLE_INFO`) or the textual content already covered by AC3 of SPEC 0018 (title/meta/VIN/plate).
- Does not affect the existing 3D viewer (`renderVehicle3dSlot`, SPEC 0009/0016); it is a different decorative element, in another card of the legacy grid.

## Acceptance Criteria
- [x] AC1: `GET /img/vehicles/seat-ibiza-6f-wireframe.png` returns 200 with `Content-Type: image/png`; integration test (same pattern as `web_shell_static.test.ts`).
- [x] AC2: `renderHero(VEHICLE_INFO)` produces an `<img class="hero-silhouette">` with `src="/img/vehicles/seat-ibiza-6f-wireframe.png"`, `alt=""`, `aria-hidden="true"`, as the first child of `.hero-widget`; jsdom unit test on the pure render function (extends the `renderHero` describe in `web_home_render.test.ts`).
- [x] AC3: The hero title and meta chips (`.hero-title`, `.hero-meta`) are still present with the same content as before (Seat Ibiza 6F, MQB A0, VIN/Matrícula "—"); no existing AC3 test (SPEC 0018) breaks.
- [ ] AC4: (manual user verification) In a real browser, the image fits the hero slot, without distortion or abrupt cropping, and the text is still legible on top. Note: the orchestrator verified correct loading (1536×1024) and the CSS styles (opacity 0.45, object-fit:contain) via DOM inspection in a real browser; the fine tuning of opacity/fit remains a pending visual verification by the user, since the 0.45 value is a starting point documented in the contract, not a closed design value.

## Architectural Constraints
- Pure frontend: zero new domain logic, zero new API calls.
- The image asset lives in `public/img/vehicles/`, not in `docs/design/` (which is not served); it is copied, not referenced in place.
- Keeps the testable pure-render pattern of `renderHero` (SPEC 0018): the `<img>` is built like the rest of the DOM tree (`el()`/attributes), without `innerHTML` over data.

## Affected Files (planned)
- `packages/backend/public/img/vehicles/seat-ibiza-6f-wireframe.png` (NEW: copied from `docs/design/Modelos/SeatIbiza6F.png`)
- `packages/backend/public/js/views/home.js` (MODIFIED: `renderHero()`, removes `HERO_SILHOUETTE_SVG`)
- `packages/backend/public/css/app.css` (MODIFIED: `.hero-silhouette` adapted to `<img>`)
- `packages/backend/tests/unit/web_home_render.test.ts` (MODIFIED: updates the silhouette oracle)
- `packages/backend/tests/integration/web_shell_static.test.ts` or an equivalent new integration test (MODIFIED/NEW: AC1)

## Dependencies / order
- Depends on SPEC 0018 (`renderHero`, hero shell), already completed.
- Orthogonal to SPEC 0019/0020/0021 (it does not touch telemetry), but shares the `home.js` file with SPEC 0020 (which, at the time of writing this SPEC, has a Dev agent actively working on that same file). **Do not orchestrate in parallel with 0020**: queue it after 0020 (and preferably 0021) close, to avoid concurrent editing of the same file.

## Estimated Effort
- [X] S (hours): replace a static decorative element with a real image, without domain logic or new state.

## prompt-score calibration notes (self-assessment)
- Clarity 9 (one-sentence objective, no ambiguity: which image replaces which element) · Specificity 8 (exact asset path, exact element to replace, verified against the real code: `HERO_SILHOUETTE_SVG` line, `.hero-silhouette` selector) · Context 8 (explains what exists today, the hand-drawn SVG, and why it changes) · Actionability 8 (100% orchestratable; only AC4 requires manual visual review) · Scope 9 (well-bounded S, a single purpose, a single component). **Score ≈ 8.4/10 → PASSES.**
