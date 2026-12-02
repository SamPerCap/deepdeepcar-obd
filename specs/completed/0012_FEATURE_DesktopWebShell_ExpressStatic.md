# SPEC: Desktop Web Shell (HTML self-hosted servido por Express)

## Objetivo
Servir una aplicación de escritorio self-hosted en HTML/CSS/JS vanilla desde el backend Express existente (`express.static`), con una **página de inicio de bienvenida** como vista por defecto y navegación cliente a las distintas **secciones** de la web (bienvenida, dispositivos, escaneo/telemetría…), más un indicador de estado de conexión al backend por polling a `GET /health`.

## Problema/Contexto
Decisión del usuario (2026-07-06): la UI principal pasa a ser una **web de escritorio self-hosted servida por el backend del portátil** (mismo origen que el API REST), en lugar de la app React Native/Expo — que queda **congelada**. Motivos: el backend ya corre en el portátil donde está emparejado el dongle; una web servida por ese mismo Express es mismo-origen (`fetch` directo, sin CORS, sin saltos de red), sin build step, sin frameworks, sin APK. Esta SPEC es el **scaffolding** (shell) sobre el que se montan las vistas de las SPECs 0013/0014/0015.

## Reconciliación con el dominio actual (Paso 1 — verificado contra el código real)
- **El backend AÚN NO sirve estáticos**: `packages/backend/src/main.ts` solo tiene `app.use(express.json())`. Hay que montar `express.static` apuntando a un nuevo directorio `packages/backend/public/`.
- **Rutas reales que NO deben romperse** al montar static: `GET /health` (devuelve `{ status: 'ok' }`, `HealthStatusDTO`), y las rutas `/api/*` (`/api/devices*`, `/api/sensors/:id/readings`). `express.static` solo sirve archivos existentes en `public/` y delega con `next()` cuando no hay match, así que no ensombrece `/api` ni `/health`; aun así el orden de montaje se documenta explícitamente.
- **El health está en `/health`, NO en `/api/health`** — el indicador de conexión debe apuntar a `/health`.
- **Sin build step**: HTML/CSS/JS servidos tal cual desde `public/`. Cero dependencias de runtime nuevas (`express.static` es parte de Express, ya instalado).

## Decisiones necesarias antes de orquestar (recomendación del redactor; confirmar)
- **D1 — Navegación cliente**: (recomendado) navegación client-side simple por **mostrar/ocultar secciones** con hash routing (`#home`, `#devices`, `#dashboard`), sin recargar y sin router de terceros. Alternativa: multipágina (varios `.html`) — descartada por perder estado y duplicar layout.
- **D2 — Cómo se testea el JS vanilla del front**: (recomendado) los módulos JS **puros** (ping de health, helpers) se testean con un **jest project jsdom** nuevo apuntando a `packages/backend/public/js/**`; el cableado DOM y lo visual = verificación manual. Alternativa: no testear el front y cubrir solo el `express.static` con supertest (menos cobertura). Confirmar en Arquitecto.

## Requisitos Funcionales
- [x] RF1: `main.ts` monta `app.use(express.static(<publicDir>))` sirviendo `packages/backend/public/`; `GET /` devuelve `index.html`. No se rompen `/health` ni `/api/*` (orden de montaje documentado).
- [x] RF2: `index.html` con layout base: cabecera ("Coche"), barra de navegación con enlaces a las **secciones** de la web y navegación cliente sin recarga (D1). La **Bienvenida** es la vista por defecto al cargar. Secciones del shell (placeholder por ahora, rellenadas en 0013/0014/0015):
  | Sección | Ruta (hash) | Contenido | SPEC |
  |---|---|---|---|
  | Bienvenida | `#home` | Landing: bienvenida + info vehículo + accesos a secciones | 0015 |
  | Dispositivos | `#devices` | Conectar/gestionar el dongle | 0013 |
  | Telemetría | `#dashboard` | Escaneo de sensores en vivo (telemetría) | 0014 |
  La lista de secciones debe ser **extensible** (añadir una sección futura = una entrada de nav + un contenedor, sin refactor del shell).
- [x] RF3: Indicador de estado de conexión al backend: al cargar y cada N s (configurable, p.ej. 5s), `fetch('/health')`; muestra "Conectado" ante `200 {status:'ok'}` y "Desconectado" ante fallo/timeout, sin romper la página.
- [x] RF4: CSS base propio (sin framework): tema, tipografía, layout de escritorio. `app.js` vanilla orquesta navegación + arranque; `health.js` encapsula el ping (módulo puro testeable, D2).
- [x] RF5: Estructura `public/` preparada para crecer (`public/index.html`, `public/css/`, `public/js/`, `public/js/views/`) sin build step.

## Requisitos No-Funcionales
- Cero dependencias de runtime nuevas; sin frameworks JS. JSDoc en cada módulo JS.
- Robustez y sencillez (prioridad del usuario): un fallo de `/health` nunca deja la página en blanco ni lanza excepciones no capturadas.
- No romper los tests backend existentes (regresión verde).

## Criterios de Aceptación
- [x] CA1: `GET /` responde 200 con `text/html` (el `index.html`). *(test supertest)*
- [x] CA2: Tras montar `express.static`, una ruta `/api/*` existente (p.ej. `GET /api/devices`) y `GET /health` siguen respondiendo igual (sin shadowing). *(test supertest)*
- [x] CA3: El módulo `health.js` devuelve "conectado" ante una respuesta `{status:'ok'}` mockeada y "desconectado" ante fetch rechazado/timeout. *(test jsdom + fetch mock, D2)*
- [ ] CA4: **(verificación manual del usuario)** Al abrir la web en el navegador se ve el shell (cabecera + nav) y el indicador de estado; la navegación entre vistas ocurre sin recargar.
- [ ] CA5: **(verificación manual del usuario)** Aspecto/legibilidad del layout base en pantalla de escritorio.

## Restricciones Arquitectónicas
- **Clean Arch**: la web es un **consumidor del API**; CERO lógica de dominio en el front (solo presentación + llamadas HTTP). El montaje de `express.static` vive en la capa `api`/`main.ts`.
- SRP: un módulo JS por responsabilidad (`app.js` navegación/arranque, `health.js` ping). Funciones ≤20 líneas. Sin `any` (front vanilla: JSDoc types donde aporte).
- No tocar `UDSHandler`/servicios/rutas `/api` existentes salvo el montaje de static en `main.ts`.

## Archivos Afectados (previsto)
- `packages/backend/src/main.ts` (modificar) — `express.static(publicDir)` + resolución de la ruta a `public/`
- `packages/backend/public/index.html` (new) — shell: cabecera, nav, contenedores de vista, indicador de estado
- `packages/backend/public/css/app.css` (new) — tema/layout base
- `packages/backend/public/js/app.js` (new) — navegación cliente + arranque
- `packages/backend/public/js/health.js` (new) — ping `/health` (módulo puro)
- `packages/backend/tests/integration/web_shell_static.test.ts` (new) — supertest: `GET /` sirve HTML, `/api` y `/health` intactos
- `packages/backend/tests/unit/web_health_ping.test.ts` (new) — `health.js` con fetch mock (D2; requiere jest project jsdom)
- `packages/backend/jest.config` (modificar si D2) — añadir project jsdom para `public/js`

## Dependencias / orden
- **Prerrequisito de 0013, 0014 y 0015** — todas montan sus vistas sobre este shell.
- Ninguna librería nueva.

## Esfuerzo Estimado
- [ ] **S** (montaje static + shell + health ping; sin vistas de datos).
- Wall-clock agentes esperado: ~30-45 min nominal; real probable ~8-12 min (§4.1: ~4-5x menos).

## Camino a UI moderna / escape hatches (decisión de estrategia — leer antes de futuras SPECs de front)
El front se elige **vanilla + `express.static`** para arrancar rápido y sin toolchain, pero está diseñado para crecer a una UI moderna (efectos, gráficas, 3D) **sin rehacer el backend**. La capacidad visual del navegador es idéntica con o sin framework; lo único que un framework aporta es ergonomía de estado/componentes a escala. El límite que protege el futuro es **la API REST de mismo origen** — es el mismo modelo de despliegue que usaría cualquier SPA.

Niveles de evolución (cada uno preserva el contrato REST; no es necesario adoptarlos hasta que un requisito concreto lo pida):
| Nivel | Qué se añade | Toolchain |
|---|---|---|
| 0 (esta SPEC) | Vanilla + CSS moderno (transitions/transforms/animations) | Ninguno |
| 1 | Librerías *drop-in* vendored/CDN: **uPlot/Chart.js** (gráficas en vivo — ya en 0014), **three.js** (3D del coche), **GSAP** (efectos), **Alpine.js/htmx** (reactividad sin build) | Ninguno |
| 2 | Build (Vite) + **React/Svelte/Vue** compilando al mismo `public/` que sirve Express | Vite |

**Qué mantener para que la puerta siga abierta** (invariantes que todas las SPECs de front respetan):
- Front SIN lógica de dominio — consumidor puro del API (lo hace reemplazable).
- `api_client.js` (0013) aislado del render → sobrevive a una migración de framework tal cual.
- Funciones de render **puras** separadas de transporte y estado (SRP).
- `public/` modular por sección → añadir/mover secciones sin refactor.

**Coste real del salto a nivel 2** (honesto): sobreviven `api_client.js`, los DTOs y los contratos; se reescribe **solo** la capa de render (las funciones que tocan el DOM). No se rehace lógica de negocio porque, por diseño, no vive en el front. Migración acotada y opt-in, no forzada.

## Notas de calibración prompt-score (autoevaluación del redactor)
- Claridad 8 · Especificidad 9 (rutas/DTOs reales verificados) · Contexto 8 · Accionabilidad 9 · Alcance 8 (S bien acotado). **Score ≈ 8.4/10 → PASA.**

## Retrospective

**Status**: Completada (2026-07-07). 10º datapoint de calibración de wall-clock del proyecto.

### Qué salió bien
- D1 (hash routing) y D2 (jest project jsdom) venían pre-recomendadas y justificadas en la propia SPEC; el orquestador las aceptó sin ronda de ida y vuelta con el usuario.
- El Architect (Opus) corrió **primero, no en paralelo**, para resolver el mayor riesgo de la SPEC (config jest-projects/ts-jest de D2) antes de comprometer a Tests/Dev a un contrato — variante del patrón "contratos exactos" aplicada también al orden de agentes.
- Tests (Sonnet) y Dev (Opus), en paralelo sobre archivos disjuntos (`tests/` vs `src/`+`public/`+`jest.config`) contra el contrato persistido en fichero, encajaron en forma a la primera — cero desajustes Tests/Dev.
- Review aprobó sin defectos (0 bloqueantes) y señaló de forma independiente, como nit no bloqueante, la misma desviación de tsconfig que el orquestador ya había aplicado — confirma que el fix fue razonable.
- Docs verificó `docs/index.html` en navegador real (nav conectada, sin secciones huérfanas, 0 errores Mermaid); el orquestador reconfirmó la suite verde tras el pase de Docs.
- CA4/CA5 (visual/runtime) diferidas desde el inicio a verificación manual del usuario, sin intento de cerrarlas headless.

### Qué salió mal
- **Spike de configuración ts-jest/jsdom no presupuestado**: la 1ª corrida completa de la suite falló en el project jsdom nuevo (`web`) — `SyntaxError: Unexpected token 'export'` al importar el `.js` browser-ESM vanilla (`public/js/health.js`). Causa: ts-jest 29.4.11 ignoró en silencio el objeto `tsconfig: { allowJs: true, module: 'commonjs' }` inline en la tupla de transform del contrato, cayendo de vuelta al tsconfig del backend (`allowJs:false`). Quitar `preset: 'ts-jest'` y limpiar cache no lo arreglaron. Fix real: tsconfig dedicado **en disco** (`packages/backend/tsconfig.jest-web.json`, `allowJs`+`isolatedModules`+lib DOM) referenciado por ruta en el transform. Tras el fix: 320/320 tests, 34 suites, 2 jest projects, coverage thresholds intactos.
- Generaliza (con causa técnica distinta) el patrón ya visto en SPEC 0009 (jest+GL nativo): introducir infraestructura de testing nueva es un spike de config la primera vez, no una extensión gratuita del núcleo determinista.

### Precisión de estimación
- Estimado: S / ~30-45 min nominal, ~8-12 min real. Núcleo determinista dentro del rango (Architect ~2min, Tests ~20s, Dev ~80s). El tiempo real total del orquestador se infló por el bucle de depuración ts-jest/jsdom en el camino crítico — no absorbido por el rango "S" nominal.

### Cambios hechos al workflow
- ✅ `docs/LESSONS.md` §11 (nueva): síntoma exacto ("Unexpected token 'export'" en el `.js` importado), fix exacto (tsconfig dedicado en disco, no inline), y generalización del "spike de config" a jest-projects/ts-jest.
- ✅ `CLAUDE.md` §4.1: puntero de una línea a LESSONS §11 (sin regla extensa nueva — 1ª aparición del caso, evidencia registrada en LESSONS).
- ✅ `CLAUDE.md` §4.1: 10º datapoint de calibración de wall-clock.
- ✅ `docs/RETROSPECTIVE.md`: entrada completa de Feature 0012 + fila en la tabla de Statistics.

### Verificación
- Backend: 320/320 tests PASS, 34 suites, 2 jest projects (`node`/`web`), coverage thresholds intactos.
- `docs/index.html` verificado en navegador real: nav conectada, sin secciones huérfanas, 0 errores Mermaid.
- RF1-RF5 y CA1-CA3 verificados por test y marcados `[x]`; CA4/CA5 quedan `[ ]` pendientes de verificación manual del usuario en navegador real.
