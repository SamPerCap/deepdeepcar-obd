# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# DeepDeepCar — OBD II Scanner (app Android, TypeScript)

Las reglas transversales (flujo de trabajo, git, modelos, contrato del mapa) llegan desde `~/.claude/CLAUDE.md`. Aquí solo lo específico de DeepDeepCar. Evidencia y narrativa de cada regla: `docs/LESSONS.md §N`.

⚠️ **Git**: este proyecto tiene override de commit — ver «Desviaciones de las reglas globales» al final.

**Mapa**: `.claude/PROJECT_MAP.md` (tabla de enrutado; léelo antes de abrir código). El escáner no indexa TS: el mapa se mantiene a mano al cerrar cada tarea. Deuda: `.claude/ARCHITECTURE_REVIEW.md`.

## Historia y decisiones vigentes

- **2026-07-10** — renombrado de "Coche" a "DeepDeepCar" (carpeta, repo GitHub y scope npm `@deepdeepcar/*`).
- **2026-07-11** — **npm** es el gestor oficial (antes Yarn Berry): `corepack`/Yarn requieren admin en `C:\Program Files\nodejs\`, no disponible en las sesiones de agente. `package-lock.json` se commitea.
- **2026-07-21** — **pivote a Android APK exclusivo** (`packages/mobile` es el único producto). Nada se sirve por navegador/LAN, pero todo lo construido para el track web (SPECs 0012-0021: sistema de diseño Revlink, tokens, topnav, widgets anclables, vista avanzada, ajustes/discovery) se **porta** a Android. `packages/backend/src` queda congelado como fuente de lógica de dominio (UDS/ELM327, ODX, discovery, `CodeDiscoveryService`) que se **copia** a `packages/mobile/src` bajo demanda (patrón SPEC 0024); no se despliega. El discovery corre on-device, sin HTTP. Plan vigente: `specs/ANDROID_MOBILE_ROADMAP.md`. `PROJECT_DEFINITION.md` (v1.0) es el diseño original ya superado.
- **2026-07-22** — producto redefinido como telemetría genérica: descubre on-device los PIDs/DIDs que la centralita soporta, los identifica contra un catálogo offline empaquetado (SAE J1979 + entradas curadas por OEM, SPEC 0032 y ampliaciones 0040-0043) y muestra telemetría en vivo. VAG (Seat Ibiza 6F) es el primer catálogo curado, no el objetivo.

**Hardware**: Vgate iCar Pro (BLE 4.0, `react-native-ble-plx`); fallback ELM327 serial.

**Web de docs**: `docs/index.html` se actualiza según la regla global. Toda mención de un tag HTML en prosa debe ir escapada (`&lt;tag&gt;`): un `<title>`/`<script>` literal sin cierre silencia el resto del documento sin error; verificar con `document.querySelectorAll('section').length` en navegador real (§23).

## Comandos

Desde la raíz (workspaces npm: `backend`, `mobile`, `shared`):

```bash
npm install
npm run test:mobile          # = npm run test --workspace @deepdeepcar/mobile
npm run test:backend
npm run type-check           # tsc --noEmit en mobile + shared (backend: type-check:backend)
npm run lint                 # ESLint en mobile, --max-warnings 0 (CI: .github/workflows/ci.yml)
npm run dev:mobile           # expo start
npm run android --workspace @deepdeepcar/mobile   # expo run:android
```

**Scripts PowerShell** (`scripts/`, desde la raíz; fuerzan JDK 17 y recrean `local.properties`, §38): `.\scripts\check.ps1 [-Backend] [-Bundle] [-Fast]` (type-check + lint + tests con umbral de cobertura), `.\scripts\build-apk.ps1 [-Debug] [-Prebuild] [-Install]` (APK a `dist\DeepDeepCar-<versión>-<sha>-<variante>.apk`), `.\scripts\dev.ps1 [-Avd X] [-MetroOnly]` (`expo run:android` en móvil USB o emulador; sin Expo Go por el módulo nativo BLE).

`npm run build --workspace @deepdeepcar/mobile` es `expo export` (bundle JS), **no** genera un APK. El APK sale de `expo prebuild --platform android --clean` + `gradlew assembleDebug|assembleRelease` en `packages/mobile/android` (o `eas build --platform android`).

**Tests en Windows + Git Bash**: el shim de `npx jest` falla; invoca el binario por ruta desde el cwd de cada package, y córrelos por separado (§1):

```bash
cd packages/mobile  && ../../node_modules/.bin/jest.cmd --silent
cd packages/backend && ../../node_modules/.bin/jest.cmd --silent
# un solo test:
cd packages/mobile && ../../node_modules/.bin/jest.cmd src/hooks/useConnection.test.ts -t "nombre del test"
```

Los tests de mobile son Jest + `@testing-library/react-native`, colocados junto al fuente (`Foo.tsx` + `Foo.test.tsx`).

## Arquitectura de `packages/mobile/src`

Clean Architecture; las dependencias apuntan hacia `core/`.

- `core/` — dominio puro: `value_objects/` (p. ej. `sensor_definition`), `interfaces/` (puertos como `code_catalog_repository`), `constants/`, `exceptions/`.
- `application/services/` — casos de uso; `code_discovery_service.ts` es el discovery portado del backend.
- `infrastructure/` — adaptadores: `ble/`, escáneres OBD/UDS (`obd_pid_scanner.ts`, …), codecs de DID, fórmulas ODX (`odx_formula_loader`/`odx_translator`), y el **catálogo empaquetado** (`obd_standard_catalog.json` + `sensor_catalog_loader.ts`/`sensor_catalog_schema.ts`, validado con zod).
- `services/` — wiring de sesión/dispositivo (`connection_session.ts`, `ble_scanner`, `ble_permissions`, `device_repository`).
- `db/` — SQLite vía `expo-sqlite` (`schema.ts`, `database.ts`).
- `store/` — zustand (`device_store`, `widget_store`). `hooks/` — puente React (`useConnection`, `useLiveReadings`, `useIdentifiedCatalog`, `useAutoRefresh`).
- `lib/` — lógica pura de presentación (identificación de códigos, vistas de log/discovery). `theme/tokens.ts` — tokens Revlink. `config/` — opciones de discovery.
- `screens/` + `navigation/RootNavigator.tsx` + `components/` — UI.

`packages/shared` contiene tipos/DTOs compartidos; `packages/backend` es solo referencia (ver pivote).

## Convenciones

- Ficheros `snake_case.ts` (componentes/pantallas React en `PascalCase.tsx`), clases PascalCase, constantes UPPER_SNAKE_CASE.
- Commits: `[SPEC NNNN] …`, `[DOCS NNNN] …`, `[FIX] …`, `[MOBILE] …`.

## Flujo de SPECs

- SPECs en `specs/{backlog,active,completed}/NNNN_*.md`, tamaño S/M (horas a 1-2 días), con "Esfuerzo Estimado"; validar con `/prompt-score` (≥7/10) antes de implementar.
- **Sanity check obligatorio**: confirma que `specs/{backlog,active}/<NNNN>_*` existe aquí y que el título encaja; BetterBus numera de forma independiente (§9).
- **SPEC spike/hardware**: separa en `## Reconciliación de alcance` lo determinista (se implementa headless) de lo que requiere hardware (diferido, confirmado con el usuario); la SPEC queda parcial en `active/` (§8).
- Propuesta pendiente de confirmar: diffear "Archivos Afectados" contra el árbol real antes de mover a `completed/` (§6).

### Diseño
- Ejemplos hand-computed usados como oráculo de tests: calcúlalos programáticamente (§14).
- Al cambiar una función/módulo compartido, grepea **todos** sus llamadores en `src/` y sus tests (§35, §36); si introduces un mutex/cola sobre un recurso inyectado por DI, grepea también a quien sostiene referencias directas al recurso (§44); si cambias el **contenido** de una constante compartida, revisa tests con literales hardcodeados de ella (§45).
- Funciones de housekeeping (purga/retención): el diseño fija su call-site de producción (§36).
- Si el diseño ya prescribe una mitigación barata para un riesgo concreto, aplícala de entrada (§4).

### Tests y review
- CAs de runtime UI (rendimiento por frame, aspecto, dispositivo real) se marcan "**verificación manual del usuario**" desde el principio (§7).
- jsdom + ts-jest transformando `.js`: tsconfig dedicado en disco, no inline (§11).
- `/code-review` de wiring IO (loops, timers, conexiones, charts): apuntar a fugas y limpieza en desmontaje (§12).

### Build Android
- Tras `expo prebuild --clean`, recrea `packages/mobile/android/local.properties` con `sdk.dir=<ruta con />` antes de Gradle (síntomas engañosos si falta). En builds en background tubeados, mira `${PIPESTATUS[0]}` (§38).

### Ficheros
- Tras un `mv`/rename hecho por un agente, verifica el destino; si "desaparece", inventaría el directorio de origen (§46).

### Documentación al cerrar
- Features-delta: fila en la tabla de la SPEC padre de `index.html`, no sección+nav propios. Verifica `index.html` en navegador real (Mermaid v11, §10).
- Marca `[x]` solo lo verificado por tests; **nunca** `[x]` una CA que diga "verificación manual del usuario" sin esa verificación real (§32).
- `PROJECT_METADATA.json`: conteo de tests por fuente sin doble conteo (§15), `coverage_percent` de un `jest --coverage` real (§26), y rollups (`specs.total`, `code.total_tests`) comprobados con `node -e` (§36).

Contexto rápido adicional: `docs/CLAUDE_DIGEST.md`.

## Desviaciones de las reglas globales

- **Git — override deliberado del usuario (2026-07-10)**: en DeepDeepCar (y BetterBus) Claude SÍ puede hacer `git commit`/push sin confirmación por paso. No aplica a otros proyectos.
  - Se mantienen las salvaguardas: revisar `git status`/`git diff`, listar ficheros explícitos, nada de `--no-verify`/`--amend`/`push --force` salvo petición explícita.
  - Verificar `git rev-parse --is-inside-work-tree` antes; si no hay `.git`, avisar al usuario.
  - **Solo la sesión principal, tras su propia verificación; nunca subagentes** (incidente SPEC 0027, commit `8aa454c`; §33).
