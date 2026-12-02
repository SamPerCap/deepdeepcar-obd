# SPEC 0023 — Contrato (Silueta del hero → wireframe real del Seat Ibiza 6F)

Tier S. Front puro, un solo componente decorativo. Contrato escrito directamente por el orquestador (sin ronda de Architect completa) porque la investigación de código ya se hizo al redactar la SPEC — ubicaciones y valores verificados contra el repo real, no supuestos.

## 1. Estado real verificado

- `packages/backend/public/js/views/home.js` líneas 32-38: constante `HERO_SILHOUETTE_SVG`, un `<svg class="hero-silhouette">` dibujado a mano.
- Línea 216: `widget.appendChild(staticMarkup(HERO_SILHOUETTE_SVG));` — primer hijo de `.hero-widget` dentro de `renderHero(info)`.
- `packages/backend/public/css/app.css` línea 163: `.hero-silhouette { position: absolute; top: 14px; right: -10px; width: 82%; height: auto; opacity: 0.85; }`.
- Línea 884: `.hero-silhouette { display: none; }` dentro de `@media (max-width: 760px)`.
- `docs/design/Modelos/SeatIbiza6F.png`: 1536×1024, PNG RGBA (con transparencia).
- `packages/backend/public/` no tiene hoy ningún subdirectorio de imágenes — Express ya sirve `public/` entero vía `express.static`, así que basta con crear `public/img/vehicles/` y colocar el archivo ahí, sin tocar configuración.

## 2. Asset (Dev)

Copiar (no mover) `docs/design/Modelos/SeatIbiza6F.png` → `packages/backend/public/img/vehicles/seat-ibiza-6f-wireframe.png`, byte-idéntico (sin recomprimir).

## 3. `renderHero()` — cambio exacto (Dev)

Eliminar la constante `HERO_SILHOUETTE_SVG` y su uso. Sustituir por una función pura nueva:

```js
/** Silueta decorativa del hero: wireframe real del vehículo, imagen estática sin datos. */
function renderHeroSilhouette() {
  const img = /** @type {HTMLImageElement} */ (el('img', 'hero-silhouette'));
  img.src = '/img/vehicles/seat-ibiza-6f-wireframe.png';
  img.alt = '';
  img.setAttribute('aria-hidden', 'true');
  return img;
}
```

En `renderHero(info)`, reemplazar:
```js
widget.appendChild(staticMarkup(HERO_SILHOUETTE_SVG));
```
por:
```js
widget.appendChild(renderHeroSilhouette());
```

Mismo punto de inserción (primer hijo de `.hero-widget`, antes de `.hero-content`), sin cambiar el resto de `renderHero`.

**Oráculo exacto para Tests (CA2)**: `renderHero(VEHICLE_INFO).firstElementChild` es un `<img class="hero-silhouette">` con `src="/img/vehicles/seat-ibiza-6f-wireframe.png"`, `alt=""`, `getAttribute('aria-hidden')==='true'`.

## 4. `app.css` — ajuste de `.hero-silhouette` para `<img>` (Dev)

El PNG real es ~3:2 (1536×1024), a diferencia del `viewBox="0 0 480 160"` (3:1) del SVG anterior — mantener `width:82%` deformaría la proporción si se fuerza una `height` fija. Contrato exacto:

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

Cambios respecto al bloque actual: `opacity` baja de `0.85` a `0.45` (RF4 — con una foto real de mayor densidad visual que el trazado fino del SVG, 0.85 competiría con el texto; 0.45 mantiene el elemento como fondo discreto) — **valor de partida a ajustar en CA4 (verificación manual)**, no es un número final cerrado por diseño. `max-height`/`object-fit:contain` son nuevos, evitan que la imagen se recorte de forma agresiva verticalmente. `pointer-events:none` es nuevo (buena práctica para un elemento puramente decorativo, evita que capture clicks/hover sin ninguna funcionalidad).

La regla `@media (max-width:760px) { .hero-silhouette { display:none; } }` (línea 884) **no cambia** — sigue aplicando igual a un `<img>` que a un `<svg>`.

## 5. Archivos y responsables

| Archivo | Acción | Responsable |
|---|---|---|
| `packages/backend/public/img/vehicles/seat-ibiza-6f-wireframe.png` | NUEVO (copia) | Dev |
| `packages/backend/public/js/views/home.js` | MODIFICADO (`renderHero`, retira `HERO_SILHOUETTE_SVG`) | Dev |
| `packages/backend/public/css/app.css` | MODIFICADO (`.hero-silhouette`) | Dev |
| `packages/backend/tests/unit/web_home_render.test.ts` | MODIFICADO (actualiza el test de silueta dentro del describe de `renderHero`, CA3 existente de SPEC 0018) | Tests |
| `packages/backend/tests/integration/web_shell_static.test.ts` (o test de integración equivalente nuevo) | MODIFICADO/NUEVO (CA1: `GET /img/vehicles/seat-ibiza-6f-wireframe.png` → 200, `Content-Type: image/png`) | Tests |

## 6. Riesgos (coste trivial)

- **Test existente de `renderHero` puede asertar sobre `.hero-silhouette` como `<svg>`** (SPEC 0018 CA3): Tests debe localizar y actualizar esa aserción si existe (buscar `hero-silhouette` en `web_home_render.test.ts`), no solo añadir tests nuevos. Si no existe ninguna aserción previa sobre ese nodo, no hay riesgo.
- **`el()` helper con tag `img`**: confirmar que el helper `el(tag, cls)` ya usado en `home.js` soporta crear un `<img>` sin problema (es un `document.createElement` genérico, debería funcionar igual que con cualquier otro tag).
