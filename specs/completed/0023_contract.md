# SPEC 0023: Contract (Hero silhouette → real Seat Ibiza 6F wireframe)

Tier S. Pure frontend, a single decorative component. Contract written directly by the orchestrator (without a full Architect round) because the code investigation was already done when drafting the SPEC; locations and values verified against the real repo, not assumed.

## 1. Verified real state

- `packages/backend/public/js/views/home.js` lines 32-38: constant `HERO_SILHOUETTE_SVG`, a hand-drawn `<svg class="hero-silhouette">`.
- Line 216: `widget.appendChild(staticMarkup(HERO_SILHOUETTE_SVG));` is the first child of `.hero-widget` inside `renderHero(info)`.
- `packages/backend/public/css/app.css` line 163: `.hero-silhouette { position: absolute; top: 14px; right: -10px; width: 82%; height: auto; opacity: 0.85; }`.
- Line 884: `.hero-silhouette { display: none; }` inside `@media (max-width: 760px)`.
- `docs/design/Modelos/SeatIbiza6F.png`: 1536×1024, PNG RGBA (with transparency).
- `packages/backend/public/` currently has no image subdirectory; Express already serves all of `public/` via `express.static`, so it is enough to create `public/img/vehicles/` and place the file there, without touching configuration.

## 2. Asset (Dev)

Copy (not move) `docs/design/Modelos/SeatIbiza6F.png` → `packages/backend/public/img/vehicles/seat-ibiza-6f-wireframe.png`, byte-identical (no recompression).

## 3. `renderHero()`: exact change (Dev)

Remove the constant `HERO_SILHOUETTE_SVG` and its use. Replace with a new pure function:

```js
/** Decorative hero silhouette: real wireframe of the vehicle, static image with no data. */
function renderHeroSilhouette() {
  const img = /** @type {HTMLImageElement} */ (el('img', 'hero-silhouette'));
  img.src = '/img/vehicles/seat-ibiza-6f-wireframe.png';
  img.alt = '';
  img.setAttribute('aria-hidden', 'true');
  return img;
}
```

In `renderHero(info)`, replace:
```js
widget.appendChild(staticMarkup(HERO_SILHOUETTE_SVG));
```
with:
```js
widget.appendChild(renderHeroSilhouette());
```

Same insertion point (first child of `.hero-widget`, before `.hero-content`), without changing the rest of `renderHero`.

**Exact oracle for Tests (AC2)**: `renderHero(VEHICLE_INFO).firstElementChild` is an `<img class="hero-silhouette">` with `src="/img/vehicles/seat-ibiza-6f-wireframe.png"`, `alt=""`, `getAttribute('aria-hidden')==='true'`.

## 4. `app.css`: `.hero-silhouette` adjustment for `<img>` (Dev)

The real PNG is ~3:2 (1536×1024), unlike the `viewBox="0 0 480 160"` (3:1) of the previous SVG; keeping `width:82%` would distort the proportion if a fixed `height` is forced. Exact contract:

```css
.hero-silhouette {
  position: absolute;
  top: 14px;
  right: -10px;
  width: 82%;
  height: auto;
  max-height: 92%;
  object-fit: contain;
  opacity: 0.45;
  pointer-events: none;
}
```

Changes with respect to the current block: `opacity` drops from `0.85` to `0.45` (FR4: with a real photo of higher visual density than the SVG's thin stroke, 0.85 would compete with the text; 0.45 keeps the element as a discreet background); **starting value to be adjusted in AC4 (manual verification)**, not a final number closed by design. `max-height`/`object-fit:contain` are new, they prevent the image from being cropped aggressively vertically. `pointer-events:none` is new (good practice for a purely decorative element, it prevents it from capturing clicks/hover with no functionality).

The rule `@media (max-width:760px) { .hero-silhouette { display:none; } }` (line 884) **does not change**; it applies the same to an `<img>` as to an `<svg>`.

## 5. Files and owners

| File | Action | Owner |
|---|---|---|
| `packages/backend/public/img/vehicles/seat-ibiza-6f-wireframe.png` | NEW (copy) | Dev |
| `packages/backend/public/js/views/home.js` | MODIFIED (`renderHero`, removes `HERO_SILHOUETTE_SVG`) | Dev |
| `packages/backend/public/css/app.css` | MODIFIED (`.hero-silhouette`) | Dev |
| `packages/backend/tests/unit/web_home_render.test.ts` | MODIFIED (updates the silhouette test inside the `renderHero` describe, existing AC3 of SPEC 0018) | Tests |
| `packages/backend/tests/integration/web_shell_static.test.ts` (or a new equivalent integration test) | MODIFIED/NEW (AC1: `GET /img/vehicles/seat-ibiza-6f-wireframe.png` → 200, `Content-Type: image/png`) | Tests |

## 6. Risks (trivial cost)

- **The existing `renderHero` test may assert on `.hero-silhouette` as an `<svg>`** (SPEC 0018 AC3): Tests must locate and update that assertion if it exists (search for `hero-silhouette` in `web_home_render.test.ts`), not just add new tests. If there is no previous assertion on that node, there is no risk.
- **`el()` helper with tag `img`**: confirm that the `el(tag, cls)` helper already used in `home.js` supports creating an `<img>` without problems (it is a generic `document.createElement`, it should work the same as with any other tag).
