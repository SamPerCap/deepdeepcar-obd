# SPEC 0018 — Architecture Contract (Topnav + Home shell, REVLINK system)

## 0. Critical finding that Tests MUST resolve (clash FR2 ↔ AC8)

`packages/backend/tests/integration/web_shell_static.test.ts:10` asserts `expect(res.text).toContain('Coche')`. FR2 renames the brand to **DeepDeepCar** and removes "Coche" from `index.html`. This test will break.

**Mandatory resolution (Tests):** change that line to `expect(res.text).toContain('DeepDeepCar')`. It is a legitimate update of the shell contract (not a regression). Line 11 (`toContain('connection-status')`) is kept: we keep `#connection-status`. No other existing test references the header/nav/title.

(Optional cosmetic, non-blocking: the JSDoc `api_client.js:2` says "Coche devices API"; it is not asserted, it can be left.)

---

## 1. CSS tokens to migrate (FR1) — exact `:root` block

Dev replaces **`app.css` lines 1-9** (the current `:root` with hex) with this block (values copied verbatim from the design's `css/app.css`, plus 2 backward-compatibility aliases):

```css
:root {
  --bg: oklch(13% 0.02 255);
  --bg-wash: oklch(16% 0.03 235);
  --surface: oklch(18% 0.024 255);
  --surface-2: oklch(22% 0.03 255);
  --fg: oklch(93% 0.01 255);
  --muted: oklch(65% 0.02 255);
  --border: oklch(100% 0 0 / 8%);
  --border-strong: oklch(100% 0 0 / 14%);

  --accent: oklch(78% 0.16 195);
  --accent-dim: oklch(78% 0.16 195 / 14%);
  --accent-line: oklch(78% 0.16 195 / 55%);

  --data-2: oklch(80% 0.15 80);

  --success: oklch(74% 0.16 150);
  --success-dim: oklch(74% 0.16 150 / 14%);
  --warn: oklch(80% 0.15 80);
  --warn-dim: oklch(80% 0.15 80 / 14%);
  --danger: oklch(64% 0.21 25);
  --danger-dim: oklch(64% 0.21 25 / 14%);

  --font-display: 'Orbitron', -apple-system, 'Segoe UI', sans-serif;
  --font-body: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
  --font-mono: 'JetBrains Mono', ui-monospace, 'Cascadia Code', Menlo, monospace;

  --radius: 14px;
  --radius-sm: 9px;
  --nav-h: 72px;

  /* Back-compat: existing #devices/#dashboard rules use --panel/--fg-muted.
     Aliasing them avoids rewriting every selector and keeps AC8 (SPEC 0018). */
  --panel: var(--surface);
  --fg-muted: var(--muted);
}
```

**Why the aliases:** the current `#devices`/`#dashboard`/`.home-*` rules reference `var(--panel)` and `var(--fg-muted)` (which disappear in the design's palette). Aliasing them to `--surface`/`--muted` applies the new palette globally (AC1) without touching every selector (mitigates regression risk, AC8). `--accent`, `--danger`, `--bg`, `--fg`, `--border` keep the same name → they resolve directly.

**`body` (app.css l15-22):** Dev adopts from the design (l36-47): `font-family: var(--font-body); font-size: 15px; min-height: 100vh; text-wrap: pretty;` and the `background` with the two `radial-gradient`s (l38-40). Keep `line-height: 1.5`.

**CSS blocks to PORT verbatim from the design's `css/app.css`** (copy exact values; do NOT reinvent):
- `.mono` (l48); `.scanlines` (l53-60).
- Complete topnav: l62-140 (`.topnav` … `.profile-dropdown a.danger`, incl. `@keyframes dot-pulse`).
- Hero: l147-208 (`.hero-inner` … `.health-bar span`).
- Quick actions: l211-239 (`.actions-inner` … `.action-btn.danger:hover`).
- Panel/alerts (subset): `.panel` (l253-256), `.panel-head` (l257), `.panel h3` (l258), `.alert-count` (l315-318), `.alert-list`…`.alert-empty` (l319-336).
- Responsive: from `@media (max-width:1080px)` (l413-416) port only `.hero-inner{grid-template-columns:1fr}`; from `@media (max-width:760px)` (l417-430) port `.topnav-inner`, `.brand-tag`, `.profile-name`, `.actions-inner`, `.hero-widget`, `.hero-silhouette`, `.conn-label`, `.conn-pill` (NOT those of widgets-grid/section-head/telemetry-toolbar).

**Shell layout:** apply the design's `.page` values (l143: `max-width:1440px; margin:0 auto; padding:36px 28px 72px; position:relative; z-index:2`) to the existing `.app-main` rule, and add the 760px override (`padding:24px 16px 60px`).

**Do NOT port** (out of scope — SPEC 0019/0020/0021): `.telemetry*`, `.widgets-grid`, `.widget-*`, `.gauge*`, `.section-head`, `.tlm-*`, `.modal*`, `.toast`, the design's `.device-list`, `.scan-spinner`, `@keyframes spin`.

**Name collision to watch:** the design and the current code both define `.device-list`/`.device-row` with different styles. Do NOT port the design's (the current `#devices` ones rule). `.action-btn`, `.panel`, `.hero-*`, `.health-*`, `.topnav`, `.conn-*`, `.profile*`, `.brand*` are new names, no collision.

---

## 2. Exact HTML structure of `index.html` (MODIFIED — Dev)

### 2.1 `<head>` — add Google Fonts (after the `<title>`)
```html
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Orbitron:wght@600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet" />
```
And change `<title>Coche — Diagnóstico OBD II</title>` → `<title>DeepDeepCar — Telemetría OBD</title>`.

### 2.2 Scanlines overlay — first child of `<body>` (FR6)
```html
<div class="scanlines" aria-hidden="true"></div>
```

### 2.3 Header — replace `<header class="app-header">…</header>` with:
```html
<header class="topnav">
  <div class="topnav-inner">
    <div class="brand">
      <svg class="brand-mark" width="30" height="30" viewBox="0 0 30 30" fill="none" aria-hidden="true">
        <path d="M15 2 L27 9 V21 L15 28 L3 21 V9 Z" stroke="var(--accent)" stroke-width="1.6"/>
        <path d="M15 2 V28 M3 9 L27 21 M27 9 L3 21" stroke="var(--accent)" stroke-width="0.8" opacity="0.45"/>
        <circle cx="15" cy="15" r="3.2" fill="var(--accent)"/>
      </svg>
      <div class="brand-text">
        <span class="brand-name">DeepDeepCar</span>
        <span class="brand-tag">TELEMETRÍA OBD</span>
      </div>
    </div>

    <div class="topnav-right">
      <!-- Section nav (the SPA router uses it: data-nav + aria-current). KEEP. -->
      <nav class="app-nav" aria-label="Navegación principal">
        <a href="#home" data-nav="home">Bienvenida</a>
        <a href="#devices" data-nav="devices">Dispositivos</a>
        <a href="#dashboard" data-nav="dashboard">Telemetría</a>
      </nav>

      <!-- Visible pill bound to the real state (topnav.js syncs it from #connection-status). -->
      <button class="conn-pill" id="conn-pill" data-state="disconnected" aria-live="polite">
        <span class="conn-icon" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M12 2L18 7.5L12 12L18 16.5L12 22V12L6 16.5V7.5L12 12V2Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>
        </span>
        <span class="conn-dot" aria-hidden="true"></span>
        <span class="conn-label">Sin enlace</span>
      </button>

      <!-- REAL state source: written by app.js refreshHealth() (untouched). Hidden. -->
      <div id="connection-status" class="status status--disconnected" role="status" aria-live="polite" hidden>Desconectado</div>

      <div class="profile" id="profile-menu">
        <button class="profile-trigger" id="profile-trigger" aria-haspopup="true" aria-expanded="false">
          <span class="avatar">DC</span>
          <span class="profile-name">Mi vehículo</span>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2.5 4.5L6 8L9.5 4.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <div class="profile-dropdown" id="profile-dropdown" role="menu">
          <a href="#home" role="menuitem">Home</a>
          <a href="#telemetry-advanced" role="menuitem">Telemetría avanzada</a>
          <a href="#ajustes" role="menuitem">Ajustes</a>
          <span role="menuitem" class="danger" aria-disabled="true">Cerrar sesión</span>
        </div>
      </div>
    </div>
  </div>
</header>
```

**Key header decisions:**
- **`.app-nav` with `data-nav` is KEPT** inside the topnav. `app.js:showSection` uses it for `aria-current` and it is the only UI path to `#devices`/`#dashboard`. The profile menu adds extra destinations (FR2), it does not replace them.
- **`#connection-status` is kept with `hidden`**: `app.js:refreshHealth()` keeps writing its `textContent` + classes `status--connected/--disconnected` without touching `app.js`. It becomes a state source; the `conn-pill` is the visible one. Add in CSS `#connection-status[hidden]{display:none}` (or rely on the `hidden` attribute).
- Dropdown links **without `data-nav`**. `#telemetry-advanced` and `#ajustes` are NOT in `app.js:SECTIONS` → `currentSection()` falls back to `'home'` (document: link visible, destination deferred to SPEC 0020/0021; breaks nothing).
- Brand/avatar: "REVLINK/J.Serra/JS" from the design are placeholders → replaced with "DeepDeepCar / Mi vehículo / DC". The brand SVG is kept (generic, reconciliation).

### 2.4 `#home` section — the `<section id="home">` keeps its wrapper and `#home-body` (FROZEN contract that `initHomeView` queries). The `<h2>Bienvenida</h2>` + `<p>` may be kept (no test asserts them) — recommended to keep them to minimize churn. **All the new content is injected by `home.js` into `#home-body`** (see §3). Do not add static hero/actions/alerts markup.

### 2.5 `<script>` — add the topnav module (next to the others, before or after home.js):
```html
<script type="module" src="/js/views/topnav.js"></script>
```

**DO NOT add** the design's 3 modals (pair/dtc/telemetry) nor their scripts (`catalog.js`, the design's `app.js`) — out of scope.

---

## 3. Exact signatures — JS modules

### 3.1 `packages/backend/public/js/views/topnav.js` (NEW — Dev)

Constants and **pure functions (unit-test, Tests)** — DOM-in/DOM-out, no globals, no IO, they do not throw with `null`:

```js
/** Pill labels per state. */
export const CONN_PILL_LABELS = Object.freeze({
  connected: 'Conectado · OBD-II',
  connecting: 'Sincronizando…',
  disconnected: 'Sin enlace',
});
/** Hero badge labels per state. */
export const HERO_BADGE_LABELS = Object.freeze({
  connected: 'Enlace activo',
  connecting: 'Sincronizando…',
  disconnected: 'Sin enlace',
});

/**
 * Derives the pill's visual state by reading the class of #connection-status.
 * Only produces 'connected' | 'disconnected' (the 'connecting' state is transient
 * and is applied imperatively by the quick-action, not by this source). Never throws.
 * @param {Element|null} statusEl
 * @returns {'connected'|'disconnected'}
 */
export function connPillStateFromStatus(statusEl) { /* contains('status--connected') ? … */ }

/**
 * Applies a state to the pill: pill.dataset.state + textContent of .conn-label. Never throws.
 * @param {Element|null} pill
 * @param {'connected'|'connecting'|'disconnected'} state
 * @returns {void}
 */
export function applyConnPillState(pill, state) { /* set data-state; querySelector('.conn-label').textContent = CONN_PILL_LABELS[state] */ }

/**
 * Applies a state to the hero badge: badge.dataset.state + textContent of
 * .hero-badge-label (preserves the .pulse-dot child). Never throws.
 * @param {Element|null} badge
 * @param {'connected'|'connecting'|'disconnected'} state
 * @returns {void}
 */
export function applyHeroBadge(badge, state) { /* set data-state; .hero-badge-label.textContent = HERO_BADGE_LABELS[state] */ }

/**
 * Syncs the whole connection UI (pill + hero badge) from #connection-status.
 * Looks up #conn-pill and #hero-badge under `root`. Pure with respect to IO. Never throws.
 * (This is the target of the jsdom test of AC2.)
 * @param {Element|null} statusEl
 * @param {Document|HTMLElement} [root=document]
 * @returns {void}
 */
export function syncConnUi(statusEl, root) { /* state = connPillStateFromStatus; applyConnPillState(#conn-pill); applyHeroBadge(#hero-badge) */ }
```

**IO wiring (manual-verify, NO unit-test)** — separated from the pure part:
```js
/**
 * Wires the topnav: profile dropdown (toggle/aria/close on outside click) and
 * a MutationObserver over #connection-status that calls syncConnUi on every
 * class change. Does an initial sync. IO/side-effecting.
 * @param {Document} [doc=document]
 * @returns {void}
 */
export function initTopnav(doc) { /* observer attributeFilter:['class'] over #connection-status; profile-trigger toggle '.open'; document click closes */ }

window.addEventListener('DOMContentLoaded', () => initTopnav(document));
```

### 3.2 `packages/backend/public/js/views/home.js` (MODIFIED — Dev)

**Keep unchanged** the existing exports (covered by tests that must stay green): `renderVehicleCard`, `isAnyConnected`, `renderConnectionStatus`, `renderSensorMenu`, `renderVehicle3dSlot`, `renderNavCards`, `wireVehicleName`, and the `el(tag,cls,text)` helper. Keep the `home:rendered` dispatch and the inclusion of `renderVehicle3dSlot()` (SPEC 0016 depends on `#vehicle-3d-slot`).

**New pure exports (unit-test, Tests)** — built with the `el()` helper, no `innerHTML` over data (the static decorative SVG may go through `innerHTML` in a private helper; data always through `textContent`), functions ≤20 lines (split into private sub-helpers if needed):

```js
/**
 * Vehicle hero widget with REAL data. Title = `${make} ${model}`.
 * Meta chips: Plataforma=<info.platform>, VIN=—, Matrícula=—. Includes #hero-badge
 * (data-state="disconnected", .hero-badge-label "Sin enlace") and the decorative silhouette.
 * @param {import('../vehicle_info.js').VehicleInfo} info
 * @returns {HTMLElement} <article class="hero-widget" id="hero-widget"> (AC3)
 */
export function renderHero(info) {}

/** Fixed definitions of the 2 health cards (no real DID → permanent nodata). */
export const HEALTH_CARDS = Object.freeze([
  { id: 'battery', label: 'Voltaje de batería' },
  { id: 'coolant', label: 'Temperatura del refrigerante' },
]);

/**
 * Health card in the SPEC 0014 state pattern. For status 'nodata':
 * .health-status with text "Sin datos" (no ok/warn/danger class), value "—"
 * (NEVER an invented number, AC4), bar at width:0%. `status`/`value` stay
 * parameterized for the day a real DID exists (ok/warn/danger).
 * @param {{id:string,label:string}} def
 * @param {'ok'|'warn'|'danger'|'nodata'} [status='nodata']
 * @param {{ value?: string, unit?: string, fraction?: number, statusLabel?: string }} [data]
 * @returns {HTMLElement} <article class="health-card" data-health="{id}" data-status="{status}">
 */
export function renderHealthCard(def, status, data) {}

/** .health-cards container with the 2 cards in nodata. @returns {HTMLElement} */
export function renderHealthCards() {}

/**
 * Bold label of the connect button according to the real connection.
 * @param {import('../api_client.js').DeviceDTO[]|null} devices
 * @returns {string} isAnyConnected(devices) ? 'Dispositivo conectado' : 'Reconectar dispositivo'
 */
export function connectButtonLabel(devices) {}

/**
 * Quick actions (3 buttons). btn-connect (primary, label = connectButtonLabel),
 * btn-pair (ghost), btn-clear-dtc (danger, DISABLED + explanatory title, AC5).
 * @param {import('../api_client.js').DeviceDTO[]|null} devices
 * @returns {HTMLElement} <section class="actions"> with .actions-inner
 */
export function renderQuickActions(devices) {}

/**
 * Alerts panel in permanent EMPTY state (FR7): head "Alertas recientes del
 * motor" + count "0"; .alert-empty visible with "Sin códigos activos. Todo en rango.".
 * Zero rows, zero fake data.
 * @returns {HTMLElement} <article class="panel panel-alerts">
 */
export function renderAlertsPanel() {}

/**
 * Id of the device to (re)connect: favorite → connected → first → null.
 * @param {import('../api_client.js').DeviceDTO[]|null} devices
 * @returns {string|null} never throws.
 */
export function pickActiveDeviceId(devices) {}

/**
 * Invokes connectDeviceTransport(id) of the active device. If there is no id, it does not call
 * and resolves null. (Target of AC6, with api_client mocked.)
 * @param {typeof import('../api_client.js')} apiModule
 * @param {import('../api_client.js').DeviceDTO[]|null} devices
 * @returns {Promise<unknown>}
 */
export function connectActiveDevice(apiModule, devices) {}
```

**Exact texts (oracles for Tests):**
- btn-clear-dtc `title` (AC5): `"Requiere lectura/borrado de DTC (Modo 03/04 UDS), no implementado todavía"`.
- alert-empty (FR7): `"Sin códigos activos. Todo en rango."`.
- health card nodata: status label `"Sin datos"`, value `"—"`.
- hero meta VIN/Matrícula: `"—"`.
- hero title with `VEHICLE_INFO`: `"Seat Ibiza 6F"`; bold Plataforma chip: `"MQB A0"`.

**IO wiring of `initHomeView` (MODIFIED, manual-verify):**
- Composition in `#home-body` via `replaceChildren(...)`, in this order:
  1. `heroInner` = `<div class="hero-inner">` with `renderHero(VEHICLE_INFO)` + `renderHealthCards()`.
  2. `renderQuickActions(null)` (initial state; re-rendered after `listDevices`).
  3. `legacyGrid` = `<div class="home-legacy-grid">` wrapping the current content: `renderVehicle3dSlot()`, `renderConnectionStatus(null)`, `renderNavCards()`, `renderSensorMenu(SENSOR_CATALOG)`, `renderVehicleCard(VEHICLE_INFO)`.
  4. `renderAlertsPanel()`.
- `wireVehicleName(document, VEHICLE_INFO)` (same as today).
- `api.listDevices()` → in `.then`: (a) `replaceWith` the `#home-connection` (same as today), (b) replace the `.actions` with `renderQuickActions(devices)` and **rewire** its buttons; store `devices` for the connect handler.
- Handlers (IO):
  - **btn-connect** click: `applyConnPillState(#conn-pill,'connecting')` + `applyHeroBadge(#hero-badge,'connecting')` (import from `topnav.js`); then `await connectActiveDevice(api, devices)`; in `finally`/after resolving, `syncConnUi(#connection-status, document)` to re-derive from the real state (WITHOUT `setTimeout` — AC6). Wrap in try/catch so as not to break the view.
  - **btn-pair** click: `location.hash = '#devices'` (reuses the real `#devices` flow; reconciliation). No modal.
  - **btn-clear-dtc**: `disabled`, no handler.
- Keep the sensor-menu listener and the final `dispatchEvent(new CustomEvent('home:rendered'))` as they are.

**Associated CSS (Dev, in `app.css`):** change `.home-body { display:flex; flex-direction:column; gap:24px; }` (previously grid) and add `.home-legacy-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(280px,1fr)); gap:1rem; }` — moves the old grid to the wrapper so hero/actions/alerts stack at full width. Add `.hero-badge-label {}` if needed (or inherited). `#connection-status[hidden]{display:none}`.

---

## 4. Mapping `#connection-status` → 3 `conn-pill` states (exact contract)

| Source | Trigger | Resulting state | How |
|---|---|---|---|
| `#connection-status` has `status--connected` | `app.js:refreshHealth()` (5 s poll, untouched) → MutationObserver in `initTopnav` | `connected` | `syncConnUi` → `applyConnPillState/applyHeroBadge('connected')` |
| `#connection-status` has `status--disconnected` (or any other class) | idem | `disconnected` | idem |
| "Reconectar" action in flight | click btn-connect (home.js), before `await connectActiveDevice` | `connecting` | imperative `applyConnPillState('connecting')`; on resolving, `syncConnUi` re-derives |

`connecting` does **not** come from a class of `#connection-status` (app.js never produces it); it is transient and applied by the quick-action. The observer only maps connected/disconnected. Exact labels in `CONN_PILL_LABELS`/`HERO_BADGE_LABELS` (§3.1).

---

## 5. `nodata` state of the health cards (SPEC 0014 pattern)

- Pattern to replicate: the `vm.status !== 'ok'` branch of `renderSensorCard` (`dashboard.js:122-124`) and the VM shape of `degradedVm` (`dashboard.js:49-55`, with `status:'nodata'`, `message:'Sin datos'`, `value:null`).
- `degradedVm` is **private** in `dashboard.js` — it is NOT imported. The **pattern is replicated** in `home.js:renderHealthCard` because the health cards have no `CatalogEntry` nor reading (they are permanent nodata due to the absence of a real DID, reconciliation). Rules of the nodata branch: no numeric value (`"—"`), bar at `0%`, status chip "Sin datos" without a color class, `data-status="nodata"`. The signature parameterizes `status`/`data` to paint `ok/warn/danger` the day a DID exists (via SPEC 0017) without re-touching this SPEC.

---

## 6. Files to create/modify (owner)

| File | Action | Owner |
|---|---|---|
| `packages/backend/public/css/app.css` | MODIFIED — oklch tokens + aliases, body, and ported blocks (topnav/hero/health/actions/panel/scanlines/responsive); `.home-body`→flex + `.home-legacy-grid` | Dev |
| `packages/backend/public/index.html` | MODIFIED — `<title>`, fonts, `.scanlines`, header→topnav, `#connection-status` hidden, `<script topnav.js>` | Dev |
| `packages/backend/public/js/views/topnav.js` | NEW — pure helpers + `initTopnav` | Dev |
| `packages/backend/public/js/views/home.js` | MODIFIED — new pure renders + rewired `initHomeView` (keeping previous exports) | Dev |
| `packages/backend/tests/unit/web_topnav_render.test.ts` | NEW — `connPillStateFromStatus`, `applyConnPillState`, `applyHeroBadge`, `syncConnUi` (AC2) | Tests |
| `packages/backend/tests/unit/web_home_render.test.ts` | EXTENDED — `renderHero` (AC3), `renderHealthCard`/`renderHealthCards` (AC4), `renderQuickActions`+`title` (AC5), `pickActiveDeviceId`+`connectActiveDevice` with api mock (AC6), `connectButtonLabel`, `renderAlertsPanel` (FR7). Do NOT modify the existing assertions. | Tests |
| `packages/backend/tests/integration/web_shell_static.test.ts` | MODIFIED — `'Coche'` → `'DeepDeepCar'` (§0) | Tests |

Test infra already ready (do not touch): jest project `web` (jsdom) with `tsconfig.jest-web.json` (`allowJs`+`isolatedModules`), tests import from `../../public/js/...`. Run by direct path: `cd packages/backend && ../../node_modules/.bin/jest.cmd --selectProjects web --silent` (and `--selectProjects backend` for the static shell).

---

## 7. Risks + mitigation (trivial cost)

1. **`'Coche'` asserted in the static shell test (§0)** — clash FR2↔AC8. Mitigation: update the assertion to `'DeepDeepCar'` (Tests). Cost: 1 line. **It is the main trap; without this there is no green-on-first-try.**
2. **External Google Fonts (Orbitron/JetBrains Mono)** — offline/CSP might leave it without fonts. Mitigation: the fallbacks are already in `--font-display/--font-body/--font-mono`; the app works without the webfonts. jsdom does not download them → no impact on tests. (Self-hosting = out of scope.)
3. **`--panel`/`--fg-muted` disappear from the design** but `#devices`/`#dashboard` rules use them. Mitigation: aliases in `:root` (§1) → AC1 (new palette global) + AC8 (nothing breaks) simultaneously.
4. **`.home-body` was grid** and would grid-ify hero/actions. Mitigation: `.home-body`→flex column + `.home-legacy-grid` wrapper for the old cards.
5. **`#connection-status` is written by `app.js` (do not touch the router)** — if removed, `refreshHealth` breaks (null-safe but would lose the state). Mitigation: keep it with `hidden` as the state source; the pill mirrors it via MutationObserver. Zero changes in `app.js`.
6. **`#telemetry-advanced`/`#ajustes` links without a section** → `currentSection()` falls back to `home`. It is not an error (documented); do not add to `SECTIONS` (those sections are SPEC 0020/0021).
7. **`textContent` over elements with children** (pill `.conn-label`, badge `.hero-badge-label`) — write into the child span, never into the container, so as not to erase `.conn-dot`/`.pulse-dot`. Reflected in the signatures of `applyConnPillState`/`applyHeroBadge`.

There is no circular import (topnav.js does not import home.js; home.js imports 3 symbols from topnav.js for the pill/badge state in the quick-action — single direction). `connectActiveDevice(apiModule, devices)` receives the api module as a parameter → AC6 testable without an ESM mock.
