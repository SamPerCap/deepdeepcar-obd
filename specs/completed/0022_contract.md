# Design contract: SPEC 0022 (Car Deployment: LAN launcher + access)

Conventions confirmed against the real code: `src` imports via the `@/` alias, tests in `packages/backend/tests/unit/*.test.ts` with `import { X } from '@/...'`, winston logger singleton exported from `@/config` (JSON format, `logger.info(string)`), entrypoint guard `if (require.main === module)` in `main.ts`.

---

## 1. Pure function: file `packages/backend/src/infrastructure/network_interfaces.ts` (NEW)

Two small pure functions (SRP; they separate filtering from formatting so AC1 and AC2 are tested in isolation) plus a convenience combiner consumed by `main.ts`. **None of them calls `os.networkInterfaces()` internally**; they receive the dict as a parameter so they are mockable.

```typescript
import type { NetworkInterfaceInfo } from 'os';

/**
 * AC1 — Filters an interface map (shape of os.networkInterfaces())
 * down to the active non-internal (non-loopback) IPv4 addresses.
 * Guards against undefined entries of the Dict. Preserves the insertion
 * order of the interfaces. Does not deduplicate (not relevant in practice).
 *
 * @param interfaces  Interface -> infos map (e.g. os.networkInterfaces()).
 * @returns           List of non-internal IPv4 IPs, e.g. ['192.168.1.42'].
 */
export function listLanIpv4Addresses(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>
): string[];

/**
 * AC2 — Formats the HTTP access URLs. Always includes
 * 'http://localhost:<port>' as the FIRST element, followed by one URL
 * 'http://<ip>:<port>' for each IP received, in the same order.
 *
 * @param addresses  IPv4 IPs (typically the output of listLanIpv4Addresses).
 * @param port       Listening port (config.port).
 * @returns          ['http://localhost:3000', 'http://192.168.1.42:3000', ...]
 */
export function formatAccessUrls(addresses: string[], port: number): string[];

/**
 * Convenience used by the entrypoint (main.ts). Combines the two
 * above: getAccessUrls(os.networkInterfaces(), config.port).
 */
export function getAccessUrls(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>,
  port: number
): string[];
```

**Exact behavior contract (oracle for Tests):**

- `listLanIpv4Addresses`:
  - Iterates `Object.values(interfaces)`; each value may be `undefined` → it is skipped.
  - For each `NetworkInterfaceInfo` it includes `info.address` if and only if `info.family === 'IPv4'` **and** `info.internal === false`.
  - Returns `[]` if there is only loopback or the map is empty.
  - Order = iteration order of the object's keys, and within each interface, the array order.
- `formatAccessUrls`:
  - `formatAccessUrls([], 3000)` → `['http://localhost:3000']`.
  - `formatAccessUrls(['192.168.1.42'], 3000)` → `['http://localhost:3000', 'http://192.168.1.42:3000']`.
  - Localhost is ALWAYS present and first, even if `addresses` is empty.
- `getAccessUrls(ifaces, port)` ≡ `formatAccessUrls(listLanIpv4Addresses(ifaces), port)`.

**Note for Tests (`family` comparison):** in Node's TS typings, `NetworkInterfaceInfo.family` is of type `string` (`'IPv4'`/`'IPv6'`). Mocks must use `family: 'IPv4'` (string), not `4`. Each mock object must carry at least `{ address, family, internal }`; the other fields (`netmask`, `mac`, `cidr`, `scopeid`) are optional for filtering but, if the TS compiler requires them in the literal, include them with dummy values or cast the literal with `as NetworkInterfaceInfo`.

---

## 2. Invocation from `packages/backend/src/main.ts` (MODIFIED)

Only the interior of the entrypoint guard changes. `createApp()` **is not touched** (guarantees AC5).

- **New imports** (next to the existing ones):
  ```typescript
  import os from 'os';
  import { getAccessUrls } from '@/infrastructure/network_interfaces';
  ```
- **Inside `app.listen(config.port, () => { ... })`**, after the existing line `logger.info(\`Coche backend listening on port ${config.port}\`)`, add:
  ```typescript
  logger.info('Accessible on this network at:');
  for (const url of getAccessUrls(os.networkInterfaces(), config.port)) {
    logger.info(`  ${url}`);
  }
  ```

Exact format of the log lines produced (one per `logger.info`, each emitted as a winston JSON record with `message` equal to the given string):
- `Coche backend listening on port 3000` (existing line, unchanged)
- `Accessible on this network at:`
- `  http://localhost:3000`
- `  http://192.168.1.42:3000`  (one per detected LAN IP, with two spaces of indentation)

This wiring lives under `/* istanbul ignore if */` (not covered by unit tests); the testable logic is 100% in `network_interfaces.ts`.

---

## 3. `scripts/start-car.bat` (NEW, repo root; the `scripts/` directory does not exist yet and must be created)

Exact content (pure ASCII to avoid Windows console codepage problems; uses `call` so npm's `errorlevel` returns to the batch; `if errorlevel 1` = exit code ≥ 1, which is what npm returns if the build fails). The batch file's own text (comments and console messages) is quoted verbatim as it exists in the file:

```bat
@echo off
setlocal
rem Lanzador de un clic para uso en el coche (SPEC 0022).
rem Doble clic desde el Explorador de Windows. No requiere admin.
rem cd al raiz del repo (este .bat vive en scripts/).
cd /d "%~dp0.."

echo ============================================
echo   DeepDeepCar - Arranque para uso en coche
echo ============================================
echo.
echo [1/2] Compilando backend...
call npm run build --workspace @deepdeepcar/backend
if errorlevel 1 (
  echo.
  echo [ERROR] La compilacion ha fallado. No se arranca el servidor.
  echo Revisa los errores de arriba, corrige y vuelve a ejecutar este archivo.
  echo.
  pause
  exit /b 1
)

echo.
echo [2/2] Build OK. Arrancando el servidor...
echo Cuando aparezcan las URLs http://... abrelas desde la tablet
echo (misma red Wi-Fi). Pulsa Ctrl+C en esta ventana para detener.
echo.
call npm start --workspace @deepdeepcar/backend

echo.
echo El servidor se ha detenido.
pause
```

AC3 contract points covered: it references the real npm scripts (`build`/`start` of the `@deepdeepcar/backend` workspace, confirmed in the SPEC); it visibly aborts (`[ERROR]` + `pause` + `exit /b 1`) if `npm run build` returns ≠0, without reaching `npm start`; it requires no admin.

---

## 4. `docs/RUN_IN_CAR.md` (NEW): structure and firewall command

Section structure:

1. **Title + one sentence**: how to use DeepDeepCar inside the car (backend on the laptop, tablet as a screen on the same network).
2. **Prerequisites**: laptop with the repo and `npm install` done; Vgate BLE dongle paired; tablet with a browser; both on the same Wi-Fi network (laptop hotspot or the car's router).
3. **One-time firewall step (manual, only once)**: explicit warning that **the user runs it**, in a console/PowerShell **as Administrator**, because it modifies system security configuration. Exact command to document (NOT executed by the agent):
   ```
   netsh advfirewall firewall add rule name="DeepDeepCar backend (TCP 3000)" dir=in action=allow protocol=TCP localport=3000
   ```
   Also include, for reference, how to revert it:
   ```
   netsh advfirewall firewall delete rule name="DeepDeepCar backend (TCP 3000)"
   ```
   Note: if `PORT` is changed via environment variable, adjust `localport` to the same value.
4. **Start in the car (FR4 flow)**: double-click `scripts\start-car.bat` from Explorer → wait for `Build OK` → read the `http://<IP>:<port>` lines in the console.
5. **Connect the tablet**: join the tablet to the same Wi-Fi; open the printed LAN URL in its browser (e.g. `http://192.168.1.42:3000`), not the `localhost` one; verify that the UI loads and allows connecting a device / reading sensors (AC4, manual user verification).
6. **Troubleshooting**: the tablet does not load → check that the firewall step was done and that both are on the same network; the `.bat` closes after `[ERROR]` → the build failed, read the error; multiple IPs printed → use the one of the active Wi-Fi interface.

## 5. `README.md` (MODIFIED)

Add a link to the new guide, under a usage/deployment section: `Uso dentro del coche (acceso LAN + lanzador): ver docs/RUN_IN_CAR.md` (In-car use (LAN access + launcher): see docs/RUN_IN_CAR.md).

---

## Exact list of files to create/modify

| File | Action | Owner |
|---|---|---|
| `packages/backend/src/infrastructure/network_interfaces.ts` | NEW | Dev |
| `packages/backend/src/main.ts` | MODIFIED (only inside the `if (require.main === module)` guard) | Dev |
| `packages/backend/tests/unit/network_interfaces.test.ts` | NEW | Tests |
| `scripts/start-car.bat` | NEW (also create the `scripts/` directory) | Dev |
| `docs/RUN_IN_CAR.md` | NEW | Docs |
| `README.md` | MODIFIED (link to the guide) | Docs |

---

## Risks and mitigations (trivial cost)

- **`family` string vs numeric across Node versions**: Node's typings declare `family: string`; we filter by `=== 'IPv4'`. Mitigation already applied in the contract: Tests' mocks use `family: 'IPv4'` (not `4`).
- **`undefined` values in the `os.networkInterfaces()` Dict**: `NodeJS.Dict` allows `undefined` per key. Mitigation in the `listLanIpv4Addresses` contract: skip `undefined` entries before iterating.
- **`.bat`: control does not return without `call`**: invoking `npm` (which is `npm.cmd`) without `call` would transfer control and not evaluate `errorlevel`. Mitigation already in the contract: `call npm ...` + `if errorlevel 1`.
- **Accents/UTF-8 in the `.bat` console**: mitigation: pure ASCII content.
- **AC5 (do not break existing tests)**: the change in `main.ts` is confined to the `listen()` callback under the entrypoint guard, which `supertest` never executes; `createApp()` stays intact.
