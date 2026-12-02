# SPEC 0018 — Contrato de Arquitectura (Topnav + Home shell, sistema REVLINK)

## 0. Hallazgo crítico que Tests DEBE resolver (colisión RF2 ↔ CA8)

`packages/backend/tests/integration/web_shell_static.test.ts:10` afirma `expect(res.text).toContain('Coche')`. RF2 renombra la marca a **DeepDeepCar** y elimina "Coche" de `index.html`. Este test se romperá.

**Resolución obligatoria (Tests):** cambiar esa línea a `expect(res.text).toContain('DeepDeepCar')`. Es una actualización legítima del contrato del shell (no una regresión). La línea 11 (`toContain('connection-status')`) se mantiene: conservamos el `#connection-status`. Ningún otro test existente referencia el header/nav/título.

(Cosmético opcional, no bloqueante: el JSDoc `api_client.js:2` dice "Coche devices API"; no está aserido, se puede dejar.)

---

## 1. Tokens CSS a migrar (RF1) — bloque `:root` exacto

Dev reemplaza **`app.css` líneas 1-9** (el `:root` actual con hex) por este bloque (valores copiados verbatim del `css/app.css` del diseño, más 2 alias de retrocompatibilidad):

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

  /* Back-compat: reglas existentes de #devices/#dashboard usan --panel/--fg-muted.
     Aliasarlos evita reescribir cada selector y mantiene CA8 (SPEC 0018). */
  --panel: var(--surface);
  --fg-muted: var(--muted);
}
```

**Por qué los alias:** las reglas actuales de `#devices`/`#dashboard`/`.home-*` referencian `var(--panel)` y `var(--fg-muted)` (que desaparecen en la paleta del diseño). Aliasarlos a `--surface`/`--muted` aplica la paleta nueva globalmente (CA1) sin tocar cada selector (mitiga riesgo de regresión, CA8). `--accent`, `--danger`, `--bg`, `--fg`, `--border` cambian de nombre igual → resuelven directo.

**`body` (app.css l15-22):** Dev adopta del diseño (l36-47): `font-family: var(--font-body); font-size: 15px; min-height: 100vh; text-wrap: pretty;` y el `background` con los dos `radial-gradient` (l38-40). Mantener `line-height: 1.5`.

**Bloques CSS a PORTAR verbatim del `css/app.css` del diseño** (copiar valores exactos; NO reinventar):
- `.mono` (l48); `.scanlines` (l53-60).
- Topnav completo: l62-140 (`.topnav` … `.profile-dropdown a.danger`, incl. `@keyframes dot-pulse`).
- Hero: l147-208 (`.hero-inner` … `.health-bar span`).
- Quick actions: l211-239 (`.actions-inner` … `.action-btn.danger:hover`).
- Panel/alertas (subconjunto): `.panel` (l253-256), `.panel-head` (l257), `.panel h3` (l258), `.alert-count` (l315-318), `.alert-list`…`.alert-empty` (l319-336).
- Responsive: del `@media (max-width:1080px)` (l413-416) porta solo `.hero-inner{grid-template-columns:1fr}`; del `@media (max-width:760px)` (l417-430) porta `.topnav-inner`, `.brand-tag`, `.profile-name`, `.actions-inner`, `.hero-widget`, `.hero-silhouette`, `.conn-label`, `.conn-pill` (NO los de widgets-grid/section-head/telemetry-toolbar).

**Layout shell:** aplicar los valores de `.page` del diseño (l143: `max-width:1440px; margin:0 auto; padding:36px 28px 72px; position:relative; z-index:2`) a la regla existente `.app-main`, y añadir el override 760px (`padding:24px 16px 60px`).

**NO portar** (fuera de alcance — SPEC 0019/0020/0021): `.telemetry*`, `.widgets-grid`, `.widget-*`, `.gauge*`, `.section-head`, `.tlm-*`, `.modal*`, `.toast`, `.device-list` del diseño, `.scan-spinner`, `@keyframes spin`.

**Colisión de nombres a vigilar:** el diseño y el código actual ambos definen `.device-list`/`.device-row` con estilos distintos. NO portar los del diseño (los de `#devices` actuales mandan). Los `.action-btn`, `.panel`, `.hero-*`, `.health-*`, `.topnav`, `.conn-*`, `.profile*`, `.brand*` son nombres nuevos, sin colisión.

---

## 2. Estructura HTML exacta de `index.html` (MODIFICADO — Dev)

### 2.1 `<head>` — añadir Google Fonts (tras el `<title>`)
```html
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Orbitron:wght@600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet" />
```
Y cambiar `<title>Coche — Diagnóstico OBD II</title>` → `<title>DeepDeepCar — Telemetría OBD</title>`.

### 2.2 Overlay scanlines — primer hijo de `<body>` (RF6)
```html
<div class="scanlines" aria-hidden="true"></div>
```

### 2.3 Header — reemplazar `<header class="app-header">…</header>` por:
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
      <!-- Nav de secciones (router SPA lo usa: data-nav + aria-current). CONSERVAR. -->
      <nav class="app-nav" aria-label="Navegación principal">
        <a href="#home" data-nav="home">Bienvenida</a>
        <a href="#devices" data-nav="devices">Dispositivos</a>
        <a href="#dashboard" data-nav="dashboard">Telemetría</a>
      </nav>

      <!-- Pill visible ligado al estado real (topnav.js lo sincroniza desde #connection-status). -->
      <button class="conn-pill" id="conn-pill" data-state="disconnected" aria-live="polite">
        <span class="conn-icon" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M12 2L18 7.5L12 12L18 16.5L12 22V12L6 16.5V7.5L12 12V2Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>
        </span>
        <span class="conn-dot" aria-hidden="true"></span>
        <span class="conn-label">Sin enlace</span>
      </button>

      <!-- Fuente de estado REAL: la escribe app.js refreshHealth() (intacto). Oculta. -->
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

**Decisiones clave del header:**
- **`.app-nav` con `data-nav` se CONSERVA** dentro del topnav. `app.js:showSection` la usa para `aria-current` y es la única vía UI a `#devices`/`#dashboard`. El menú de perfil añade destinos extra (RF2), no los reemplaza.
- **`#connection-status` se conserva con `hidden`**: `app.js:refreshHealth()` sigue escribiéndole `textContent` + clases `status--connected/--disconnected` sin tocar `app.js`. Pasa a ser fuente de estado; el `conn-pill` es el visible. Añadir en CSS `#connection-status[hidden]{display:none}` (o confiar en el atributo `hidden`).
- Enlaces del dropdown **sin `data-nav`**. `#telemetry-advanced` y `#ajustes` NO están en `app.js:SECTIONS` → `currentSection()` cae a `'home'` (documentar: enlace visible, destino diferido a SPEC 0020/0021; no rompe nada).
- Marca/avatar: "REVLINK/J.Serra/JS" del diseño son placeholders → sustituidos por "DeepDeepCar / Mi vehículo / DC". El SVG de marca se conserva (genérico, reconciliación).

### 2.4 Sección `#home` — el `<section id="home">` conserva su envoltura y `#home-body` (contrato FROZEN que `initHomeView` consulta). El `<h2>Bienvenida</h2>` + `<p>` se pueden conservar (ningún test los aserta) — recomiendo conservarlos para minimizar churn. **Todo el contenido nuevo lo inyecta `home.js` en `#home-body`** (ver §3). No añadir markup estático de hero/actions/alertas.

### 2.5 `<script>` — añadir el módulo topnav (junto a los otros, antes o después de home.js):
```html
<script type="module" src="/js/views/topnav.js"></script>
```

**NO añadir** los 3 modales del diseño (pair/dtc/telemetry) ni sus scripts (`catalog.js`, el `app.js` del diseño) — fuera de alcance.

---

## 3. Firmas exactas — módulos JS

### 3.1 `packages/backend/public/js/views/topnav.js` (NUEVO — Dev)

Constantes y **funciones puras (unit-test, Tests)** — DOM-in/DOM-out, sin globals, sin IO, no lanzan con `null`:

```js
/** Etiquetas del pill por estado. */
export const CONN_PILL_LABELS = Object.freeze({
  connected: 'Conectado · OBD-II',
  connecting: 'Sincronizando…',
  disconnected: 'Sin enlace',
});
/** Etiquetas del badge del hero por estado. */
export const HERO_BADGE_LABELS = Object.freeze({
  connected: 'Enlace activo',
  connecting: 'Sincronizando…',
  disconnected: 'Sin enlace',
});

/**
 * Deriva el estado visual del pill leyendo la clase de #connection-status.
 * Solo produce 'connected' | 'disconnected' (el estado 'connecting' es transitorio
 * y lo aplica imperativamente la quick-action, no esta fuente). Nunca lanza.
 * @param {Element|null} statusEl
 * @returns {'connected'|'disconnected'}
 */
export function connPillStateFromStatus(statusEl) { /* contains('status--connected') ? … */ }

/**
 * Aplica un estado al pill: pill.dataset.state + textContent de .conn-label. Nunca lanza.
 * @param {Element|null} pill
 * @param {'connected'|'connecting'|'disconnected'} state
 * @returns {void}
 */
export function applyConnPillState(pill, state) { /* set data-state; querySelector('.conn-label').textContent = CONN_PILL_LABELS[state] */ }

/**
 * Aplica un estado al badge del hero: badge.dataset.state + textContent de
 * .hero-badge-label (preserva el .pulse-dot hijo). Nunca lanza.
 * @param {Element|null} badge
 * @param {'connected'|'connecting'|'disconnected'} state
 * @returns {void}
 */
export function applyHeroBadge(badge, state) { /* set data-state; .hero-badge-label.textContent = HERO_BADGE_LABELS[state] */ }

/**
 * Sincroniza toda la UI de conexión (pill + hero badge) desde #connection-status.
 * Busca #conn-pill y #hero-badge bajo `root`. Pura respecto a IO. Nunca lanza.
 * (Este es el objetivo de la prueba jsdom de CA2.)
 * @param {Element|null} statusEl
 * @param {Document|HTMLElement} [root=document]
 * @returns {void}
 */
export function syncConnUi(statusEl, root) { /* state = connPillStateFromStatus; applyConnPillState(#conn-pill); applyHeroBadge(#hero-badge) */ }
```

**Wiring IO (manual-verify, NO unit-test)** — separado de lo puro:
```js
/**
 * Cablea el topnav: dropdown de perfil (toggle/aria/cierre por click-fuera) y
 * un MutationObserver sobre #connection-status que llama syncConnUi en cada
 * cambio de clase. Hace un sync inicial. IO/side-effecting.
 * @param {Document} [doc=document]
 * @returns {void}
 */
export function initTopnav(doc) { /* observer attributeFilter:['class'] sobre #connection-status; profile-trigger toggle '.open'; document click cierra */ }

window.addEventListener('DOMContentLoaded', () => initTopnav(document));
```

### 3.2 `packages/backend/public/js/views/home.js` (MODIFICADO — Dev)

**Conservar sin cambios** los exports existentes (los cubren tests que deben seguir verdes): `renderVehicleCard`, `isAnyConnected`, `renderConnectionStatus`, `renderSensorMenu`, `renderVehicle3dSlot`, `renderNavCards`, `wireVehicleName`, y el `el(tag,cls,text)` helper. Mantener el dispatch de `home:rendered` y la inclusión de `renderVehicle3dSlot()` (SPEC 0016 depende de `#vehicle-3d-slot`).

**Nuevos exports puros (unit-test, Tests)** — construidos con el helper `el()`, sin `innerHTML` sobre datos (el SVG decorativo estático puede ir por `innerHTML` en un helper privado; los datos siempre por `textContent`), funciones ≤20 líneas (partir en sub-helpers privados si hace falta):

```js
/**
 * Widget hero del vehículo con datos REALES. Título = `${make} ${model}`.
 * Meta chips: Plataforma=<info.platform>, VIN=—, Matrícula=—. Incluye #hero-badge
 * (data-state="disconnected", .hero-badge-label "Sin enlace") y la silueta decorativa.
 * @param {import('../vehicle_info.js').VehicleInfo} info
 * @returns {HTMLElement} <article class="hero-widget" id="hero-widget"> (CA3)
 */
export function renderHero(info) {}

/** Definiciones fijas de las 2 health cards (no hay DID real → nodata permanente). */
export const HEALTH_CARDS = Object.freeze([
  { id: 'battery', label: 'Voltaje de batería' },
  { id: 'coolant', label: 'Temperatura del refrigerante' },
]);

/**
 * Health card en el patrón de estado de SPEC 0014. Para status 'nodata':
 * .health-status con texto "Sin datos" (sin clase ok/warn/danger), valor "—"
 * (NUNCA un número inventado, CA4), barra a width:0%. `status`/`value` quedan
 * parametrizados para el día que exista un DID real (ok/warn/danger).
 * @param {{id:string,label:string}} def
 * @param {'ok'|'warn'|'danger'|'nodata'} [status='nodata']
 * @param {{ value?: string, unit?: string, fraction?: number, statusLabel?: string }} [data]
 * @returns {HTMLElement} <article class="health-card" data-health="{id}" data-status="{status}">
 */
export function renderHealthCard(def, status, data) {}

/** Contenedor .health-cards con las 2 cards en nodata. @returns {HTMLElement} */
export function renderHealthCards() {}

/**
 * Etiqueta bold del botón conectar según conexión real.
 * @param {import('../api_client.js').DeviceDTO[]|null} devices
 * @returns {string} isAnyConnected(devices) ? 'Dispositivo conectado' : 'Reconectar dispositivo'
 */
export function connectButtonLabel(devices) {}

/**
 * Quick actions (3 botones). btn-connect (primary, label = connectButtonLabel),
 * btn-pair (ghost), btn-clear-dtc (danger, DISABLED + title explicativo, CA5).
 * @param {import('../api_client.js').DeviceDTO[]|null} devices
 * @returns {HTMLElement} <section class="actions"> con .actions-inner
 */
export function renderQuickActions(devices) {}

/**
 * Panel de alertas en estado VACÍO permanente (RF7): head "Alertas recientes del
 * motor" + count "0"; .alert-empty visible con "Sin códigos activos. Todo en rango.".
 * Cero filas, cero datos falsos.
 * @returns {HTMLElement} <article class="panel panel-alerts">
 */
export function renderAlertsPanel() {}

/**
 * Id del dispositivo a (re)conectar: favorito → conectado → primero → null.
 * @param {import('../api_client.js').DeviceDTO[]|null} devices
 * @returns {string|null} nunca lanza.
 */
export function pickActiveDeviceId(devices) {}

/**
 * Invoca connectDeviceTransport(id) del dispositivo activo. Si no hay id, no llama
 * y resuelve null. (Objetivo de CA6, con api_client mockeado.)
 * @param {typeof import('../api_client.js')} apiModule
 * @param {import('../api_client.js').DeviceDTO[]|null} devices
 * @returns {Promise<unknown>}
 */
export function connectActiveDevice(apiModule, devices) {}
```

**Textos exactos (oráculos para Tests):**
- btn-clear-dtc `title` (CA5): `"Requiere lectura/borrado de DTC (Modo 03/04 UDS), no implementado todavía"`.
- alert-empty (RF7): `"Sin códigos activos. Todo en rango."`.
- health card nodata: status label `"Sin datos"`, valor `"—"`.
- hero meta VIN/Matrícula: `"—"`.
- hero title con `VEHICLE_INFO`: `"Seat Ibiza 6F"`; chip Plataforma bold: `"MQB A0"`.

**Wiring IO de `initHomeView` (MODIFICADO, manual-verify):**
- Composición en `#home-body` vía `replaceChildren(...)`, en este orden:
  1. `heroInner` = `<div class="hero-inner">` con `renderHero(VEHICLE_INFO)` + `renderHealthCards()`.
  2. `renderQuickActions(null)` (estado inicial; se re-renderiza tras `listDevices`).
  3. `legacyGrid` = `<div class="home-legacy-grid">` envolviendo el contenido actual: `renderVehicle3dSlot()`, `renderConnectionStatus(null)`, `renderNavCards()`, `renderSensorMenu(SENSOR_CATALOG)`, `renderVehicleCard(VEHICLE_INFO)`.
  4. `renderAlertsPanel()`.
- `wireVehicleName(document, VEHICLE_INFO)` (igual que hoy).
- `api.listDevices()` → en `.then`: (a) `replaceWith` el `#home-connection` (igual que hoy), (b) reemplazar el `.actions` por `renderQuickActions(devices)` y **recablear** sus botones; guardar `devices` para el handler de conectar.
- Handlers (IO):
  - **btn-connect** click: `applyConnPillState(#conn-pill,'connecting')` + `applyHeroBadge(#hero-badge,'connecting')` (import desde `topnav.js`); luego `await connectActiveDevice(api, devices)`; en `finally`/tras resolver, `syncConnUi(#connection-status, document)` para re-derivar del estado real (SIN `setTimeout` — CA6). Envolver en try/catch para no romper la vista.
  - **btn-pair** click: `location.hash = '#devices'` (reutiliza el flujo real de `#devices`; reconciliación). Sin modal.
  - **btn-clear-dtc**: `disabled`, sin handler.
- Conservar el listener de la sensor-menu y el `dispatchEvent(new CustomEvent('home:rendered'))` finales tal cual.

**CSS asociado (Dev, en `app.css`):** cambiar `.home-body { display:flex; flex-direction:column; gap:24px; }` (antes grid) y añadir `.home-legacy-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(280px,1fr)); gap:1rem; }` — traslada el grid antiguo al wrapper para que hero/actions/alertas apilen a ancho completo. Añadir `.hero-badge-label {}` si se necesita (o heredado). `#connection-status[hidden]{display:none}`.

---

## 4. Mapeo `#connection-status` → 3 estados del `conn-pill` (contrato exacto)

| Fuente | Disparador | Estado resultante | Cómo |
|---|---|---|---|
| `#connection-status` tiene `status--connected` | `app.js:refreshHealth()` (poll 5 s, intacto) → MutationObserver en `initTopnav` | `connected` | `syncConnUi` → `applyConnPillState/applyHeroBadge('connected')` |
| `#connection-status` tiene `status--disconnected` (o cualquier otra clase) | idem | `disconnected` | idem |
| Acción "Reconectar" en vuelo | click btn-connect (home.js), antes de `await connectActiveDevice` | `connecting` | `applyConnPillState('connecting')` imperativo; al resolver, `syncConnUi` re-deriva |

`connecting` **no** proviene de una clase de `#connection-status` (app.js nunca la produce); es transitorio y lo aplica la quick-action. El observer solo mapea connected/disconnected. Etiquetas exactas en `CONN_PILL_LABELS`/`HERO_BADGE_LABELS` (§3.1).

---

## 5. Estado `nodata` de las health cards (patrón SPEC 0014)

- Patrón a replicar: el branch `vm.status !== 'ok'` de `renderSensorCard` (`dashboard.js:122-124`) y la forma del VM de `degradedVm` (`dashboard.js:49-55`, con `status:'nodata'`, `message:'Sin datos'`, `value:null`).
- `degradedVm` es **privada** en `dashboard.js` — NO se importa. Se **replica el patrón** en `home.js:renderHealthCard` porque las health cards no tienen `CatalogEntry` ni reading (son nodata permanente por ausencia de DID real, reconciliación). Reglas del branch nodata: sin valor numérico (`"—"`), barra a `0%`, chip de estado "Sin datos" sin clase de color, `data-status="nodata"`. La firma parametriza `status`/`data` para pintar `ok/warn/danger` el día que exista un DID (vía SPEC 0017) sin re-tocar esta SPEC.

---

## 6. Archivos a crear/modificar (responsable)

| Archivo | Acción | Responsable |
|---|---|---|
| `packages/backend/public/css/app.css` | MODIFICADO — tokens oklch + alias, body, y bloques portados (topnav/hero/health/actions/panel/scanlines/responsive); `.home-body`→flex + `.home-legacy-grid` | Dev |
| `packages/backend/public/index.html` | MODIFICADO — `<title>`, fonts, `.scanlines`, header→topnav, `#connection-status` hidden, `<script topnav.js>` | Dev |
| `packages/backend/public/js/views/topnav.js` | NUEVO — helpers puros + `initTopnav` | Dev |
| `packages/backend/public/js/views/home.js` | MODIFICADO — nuevos renders puros + `initHomeView` recableado (conservando exports previos) | Dev |
| `packages/backend/tests/unit/web_topnav_render.test.ts` | NUEVO — `connPillStateFromStatus`, `applyConnPillState`, `applyHeroBadge`, `syncConnUi` (CA2) | Tests |
| `packages/backend/tests/unit/web_home_render.test.ts` | EXTENDIDO — `renderHero` (CA3), `renderHealthCard`/`renderHealthCards` (CA4), `renderQuickActions`+`title` (CA5), `pickActiveDeviceId`+`connectActiveDevice` con api mock (CA6), `connectButtonLabel`, `renderAlertsPanel` (RF7). NO modificar las aserciones existentes. | Tests |
| `packages/backend/tests/integration/web_shell_static.test.ts` | MODIFICADO — `'Coche'` → `'DeepDeepCar'` (§0) | Tests |

Infra de test ya lista (no tocar): proyecto jest `web` (jsdom) con `tsconfig.jest-web.json` (`allowJs`+`isolatedModules`), tests importan de `../../public/js/...`. Ejecutar por ruta directa: `cd packages/backend && ../../node_modules/.bin/jest.cmd --selectProjects web --silent` (y `--selectProjects backend` para el shell static).

---

## 7. Riesgos + mitigación (coste trivial)

1. **`'Coche'` aserido en shell static test (§0)** — colisión RF2↔CA8. Mitigación: actualizar la aserción a `'DeepDeepCar'` (Tests). Coste: 1 línea. **Es la trampa principal; sin esto no hay verde-a-la-primera.**
2. **Google Fonts (Orbitron/JetBrains Mono) externas** — offline/CSP podría dejar sin fuentes. Mitigación: los fallbacks ya están en `--font-display/--font-body/--font-mono`; la app funciona sin las webfonts. jsdom no las descarga → sin impacto en tests. (Self-host = fuera de alcance.)
3. **`--panel`/`--fg-muted` desaparecen del diseño** pero los usan reglas de `#devices`/`#dashboard`. Mitigación: alias en `:root` (§1) → CA1 (paleta nueva global) + CA8 (nada se rompe) simultáneos.
4. **`.home-body` era grid** y gridificaría hero/actions. Mitigación: `.home-body`→flex column + wrapper `.home-legacy-grid` para las cards antiguas.
5. **`#connection-status` lo escribe `app.js` (no tocar router)** — si se elimina, `refreshHealth` rompe (null-safe pero perdería el estado). Mitigación: conservarlo con `hidden` como fuente de estado; el pill lo espeja vía MutationObserver. Cero cambios en `app.js`.
6. **Enlaces `#telemetry-advanced`/`#ajustes` sin sección** → `currentSection()` cae a `home`. No es error (documentado); no añadir a `SECTIONS` (esas secciones son SPEC 0020/0021).
7. **`textContent` sobre elementos con hijos** (pill `.conn-label`, badge `.hero-badge-label`) — escribir en el span hijo, nunca en el contenedor, para no borrar `.conn-dot`/`.pulse-dot`. Reflejado en las firmas de `applyConnPillState`/`applyHeroBadge`.

No hay import circular (topnav.js no importa home.js; home.js importa 3 símbolos de topnav.js para el estado del pill/badge en la quick-action — dirección única). `connectActiveDevice(apiModule, devices)` recibe el módulo api por parámetro → CA6 testeable sin mock de ESM.
