# SPEC: Silueta del hero — sustituir el placeholder SVG por el wireframe real del Seat Ibiza 6F

## Objetivo
Sustituir la silueta decorativa SVG dibujada a mano (`HERO_SILHOUETTE_SVG`) en el hero de la Home por la imagen PNG real del wireframe del Seat Ibiza 6F aportada por el usuario, manteniendo el mismo comportamiento visual: elemento decorativo, sin datos, posicionado detrás del texto del hero (título/meta/badge), con opacidad y recorte responsive equivalentes a los actuales.

## Problema/Contexto
El hero de la Home (`renderHero`, SPEC 0018) usa una silueta SVG genérica dibujada a mano como fondo decorativo detrás del título del vehículo y sus meta-chips. El usuario ha aportado ahora un wireframe real del Seat Ibiza 6F en `docs/design/Modelos/SeatIbiza6F.png` (1536×1024, PNG con canal alfa) y quiere que sustituya a ese placeholder, ocupando el mismo lugar y con el mismo rol (decoración de fondo, texto por encima).

Estado actual verificado en el código:
- `home.js` define `HERO_SILHOUETTE_SVG` (líneas 32-38) y lo inyecta como primer hijo de `.hero-widget` dentro de `renderHero()` (línea 216).
- `app.css` (línea 163) posiciona `.hero-silhouette` en absoluto (`position:absolute; top:14px; right:-10px; width:82%; opacity:.85`) y lo oculta en móvil (`display:none` bajo 760px, línea 884).
- `packages/backend/public/` no sirve hoy ningún directorio de imágenes (`css/`, `js/`, `index.html` son los únicos hijos) — hay que crear uno y servirlo como estático (Express ya sirve `public/` completo vía `express.static`, sin cambio de configuración).

## Requisitos Funcionales
- [x] RF1: Copiar `docs/design/Modelos/SeatIbiza6F.png` a un directorio servido estáticamente por el backend (`packages/backend/public/img/vehicles/seat-ibiza-6f-wireframe.png`), sin recomprimir/recodificar — el asset tal cual lo aportó el usuario.
- [x] RF2: `renderHero()` (`home.js`) sustituye `HERO_SILHOUETTE_SVG` por un `<img class="hero-silhouette" src="/img/vehicles/seat-ibiza-6f-wireframe.png" alt="" aria-hidden="true">` — mismo rol decorativo (sin `alt` significativo, `aria-hidden`), mismo punto de inserción (primer hijo de `.hero-widget`, antes de `.hero-content`).
- [x] RF3: `app.css` ajusta `.hero-silhouette` para un `<img>` en vez de un `<svg>` inline: mantiene `position:absolute; opacity:.85` y el ocultamiento responsive (`display:none` bajo 760px), pero ajusta `width`/`object-fit`/posición para que la imagen (relación de aspecto real ~3:2, fondo transparente) encaje sin deformarse y sin tapar el texto.
- [x] RF4: El texto del hero (`.hero-content`: eyebrow, título, meta chips) sigue renderizando por encima de la imagen sin pérdida de contraste — si la opacidad actual (0.85) hace que el wireframe compita visualmente con el texto, se ajusta a la baja (banda orientativa 0.35-0.55, a validar visualmente en CA4) manteniendo la imagen como fondo, nunca como protagonista.

## Requisitos No-Funcionales
- Cero dependencias nuevas (servir un PNG estático ya lo soporta el `express.static` ya usado para `css/`/`js/`).
- No cambia ningún dato de dominio (`VEHICLE_INFO`) ni el contenido textual ya cubierto por CA3 de SPEC 0018 (título/meta/VIN/matrícula).
- No afecta el visor 3D existente (`renderVehicle3dSlot`, SPEC 0009/0016) — es un elemento decorativo distinto, en otra tarjeta del grid legacy.

## Criterios de Aceptación
- [x] CA1: `GET /img/vehicles/seat-ibiza-6f-wireframe.png` devuelve 200 con `Content-Type: image/png` — test de integración (mismo patrón que `web_shell_static.test.ts`).
- [x] CA2: `renderHero(VEHICLE_INFO)` produce un `<img class="hero-silhouette">` con `src="/img/vehicles/seat-ibiza-6f-wireframe.png"`, `alt=""`, `aria-hidden="true"`, como primer hijo de `.hero-widget` — test unit jsdom sobre la función de render pura (extiende el describe de `renderHero` en `web_home_render.test.ts`).
- [x] CA3: El título y los meta-chips del hero (`.hero-title`, `.hero-meta`) siguen presentes y con el mismo contenido que antes (Seat Ibiza 6F, MQB A0, VIN/Matrícula "—") — ningún test existente de CA3 (SPEC 0018) se rompe.
- [ ] CA4: (verificación manual del usuario) En navegador real, la imagen se ve encajada en el hueco del hero, sin deformarse ni recortarse de forma brusca, y el texto sigue siendo legible por encima. Nota: el orquestador verificó la carga correcta (1536×1024) y los estilos CSS (opacity 0.45, object-fit:contain) vía inspección DOM en navegador real; el ajuste fino de opacidad/encaje queda como verificación visual pendiente del usuario, ya que el valor 0.45 es un punto de partida documentado en el contrato, no un valor de diseño cerrado.

## Restricciones Arquitectónicas
- Front puro: cero lógica de dominio nueva, cero llamadas nuevas al API.
- El activo de imagen vive en `public/img/vehicles/`, no en `docs/design/` (que no se sirve) — se copia, no se referencia in situ.
- Mantiene el patrón render-puro testeable de `renderHero` (SPEC 0018): el `<img>` se construye igual que el resto del árbol DOM (`el()`/atributos), sin `innerHTML` sobre datos.

## Archivos Afectados (previsto)
- `packages/backend/public/img/vehicles/seat-ibiza-6f-wireframe.png` (NUEVO — copiado de `docs/design/Modelos/SeatIbiza6F.png`)
- `packages/backend/public/js/views/home.js` (MODIFICADO — `renderHero()`, retira `HERO_SILHOUETTE_SVG`)
- `packages/backend/public/css/app.css` (MODIFICADO — `.hero-silhouette` adaptado a `<img>`)
- `packages/backend/tests/unit/web_home_render.test.ts` (MODIFICADO — actualiza el oráculo de la silueta)
- `packages/backend/tests/integration/web_shell_static.test.ts` o test de integración nuevo equivalente (MODIFICADO/NUEVO — CA1)

## Dependencias / orden
- Depende de SPEC 0018 (`renderHero`, hero shell) ya completada.
- Ortogonal a SPEC 0019/0020/0021 (no toca telemetría), pero comparte el archivo `home.js` con SPEC 0020 (que en el momento de escribir esta SPEC tiene un agente Dev trabajando activamente en ese mismo archivo). **No orquestar en paralelo con 0020** — encolar tras que 0020 (y preferiblemente 0021) cierren, para evitar edición concurrente del mismo archivo.

## Esfuerzo Estimado
- [X] S (horas) — sustituir un elemento decorativo estático por una imagen real, sin lógica de dominio ni nuevo estado.

## Notas de calibración prompt-score (autoevaluación)
- Claridad 9 (objetivo de una frase, sin ambigüedad: qué imagen sustituye a qué elemento) · Especificidad 8 (ruta exacta del activo, elemento exacto a sustituir, verificado contra el código real: línea de `HERO_SILHOUETTE_SVG`, selector `.hero-silhouette`) · Contexto 8 (explica qué existe hoy — SVG a mano — y por qué cambia) · Accionabilidad 8 (100% orquestable; solo CA4 requiere revisión visual manual) · Alcance 9 (S bien acotado, un solo propósito, un solo componente). **Score ≈ 8.4/10 → PASA.**
