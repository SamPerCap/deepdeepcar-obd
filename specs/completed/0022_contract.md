# Contrato de diseño — SPEC 0022 (Car Deployment: LAN launcher + access)

Convenciones confirmadas contra el código real: imports de `src` vía alias `@/`, tests en `packages/backend/tests/unit/*.test.ts` con `import { X } from '@/...'`, logger winston singleton exportado desde `@/config` (formato JSON, `logger.info(string)`), guard de entrypoint `if (require.main === module)` en `main.ts`.

---

## 1. Función pura — archivo `packages/backend/src/infrastructure/network_interfaces.ts` (NUEVO)

Dos funciones puras pequeñas (SRP; separan filtrado de formateo para que CA1 y CA2 se testeen aislados) más un combinador de conveniencia que consume `main.ts`. **Ninguna llama a `os.networkInterfaces()` internamente** — reciben el dict por parámetro para ser mockeables.

```typescript
import type { NetworkInterfaceInfo } from 'os';

/**
 * CA1 — Filtra un mapa de interfaces (forma de os.networkInterfaces())
 * a las direcciones IPv4 activas no-internas (no-loopback).
 * Guarda contra entradas undefined del Dict. Preserva el orden de
 * inserción de las interfaces. No deduplica (no procede en la práctica).
 *
 * @param interfaces  Mapa interfaz -> infos (p.ej. os.networkInterfaces()).
 * @returns           Lista de IPs IPv4 no-internas, p.ej. ['192.168.1.42'].
 */
export function listLanIpv4Addresses(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>
): string[];

/**
 * CA2 — Formatea las URLs de acceso HTTP. Siempre incluye
 * 'http://localhost:<port>' como PRIMER elemento, seguido de una URL
 * 'http://<ip>:<port>' por cada IP recibida, en el mismo orden.
 *
 * @param addresses  IPs IPv4 (típicamente salida de listLanIpv4Addresses).
 * @param port       Puerto de escucha (config.port).
 * @returns          ['http://localhost:3000', 'http://192.168.1.42:3000', ...]
 */
export function formatAccessUrls(addresses: string[], port: number): string[];

/**
 * Conveniencia usada por el entrypoint (main.ts). Combina las dos
 * anteriores: getAccessUrls(os.networkInterfaces(), config.port).
 */
export function getAccessUrls(
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>,
  port: number
): string[];
```

**Contrato de comportamiento exacto (oráculo para Tests):**

- `listLanIpv4Addresses`:
  - Recorre `Object.values(interfaces)`; cada valor puede ser `undefined` → se omite.
  - Para cada `NetworkInterfaceInfo` incluye `info.address` si y solo si `info.family === 'IPv4'` **y** `info.internal === false`.
  - Devuelve `[]` si solo hay loopback o el mapa está vacío.
  - Orden = orden de iteración de las claves del objeto, y dentro de cada interfaz, orden del array.
- `formatAccessUrls`:
  - `formatAccessUrls([], 3000)` → `['http://localhost:3000']`.
  - `formatAccessUrls(['192.168.1.42'], 3000)` → `['http://localhost:3000', 'http://192.168.1.42:3000']`.
  - Localhost SIEMPRE presente y primero, aunque `addresses` esté vacío.
- `getAccessUrls(ifaces, port)` ≡ `formatAccessUrls(listLanIpv4Addresses(ifaces), port)`.

**Nota para Tests (comparación de `family`):** en las TS typings de Node, `NetworkInterfaceInfo.family` es de tipo `string` (`'IPv4'`/`'IPv6'`). Los mocks deben usar `family: 'IPv4'` (string), no `4`. Cada objeto mock debe traer al menos `{ address, family, internal }`; los demás campos (`netmask`, `mac`, `cidr`, `scopeid`) son opcionales para el filtrado pero, si el compilador TS los exige en el literal, inclúyelos con valores dummy o castea el literal con `as NetworkInterfaceInfo`.

---

## 2. Invocación desde `packages/backend/src/main.ts` (MODIFICADO)

Solo cambia el interior del guard de entrypoint. `createApp()` **no se toca** (garantiza CA5).

- **Nuevos imports** (junto a los existentes):
  ```typescript
  import os from 'os';
  import { getAccessUrls } from '@/infrastructure/network_interfaces';
  ```
- **Dentro de `app.listen(config.port, () => { ... })`**, tras la línea existente `logger.info(\`Coche backend listening on port ${config.port}\`)`, añadir:
  ```typescript
  logger.info('Accessible on this network at:');
  for (const url of getAccessUrls(os.networkInterfaces(), config.port)) {
    logger.info(`  ${url}`);
  }
  ```

Formato exacto de líneas de log producidas (una por `logger.info`, cada una emitida como registro JSON winston con `message` igual a la cadena dada):
- `Coche backend listening on port 3000` (línea existente, sin cambios)
- `Accessible on this network at:`
- `  http://localhost:3000`
- `  http://192.168.1.42:3000`  (una por IP LAN detectada, con dos espacios de sangría)

Este wiring vive bajo `/* istanbul ignore if */` (no cubierto por unit tests) — la lógica testeable está 100% en `network_interfaces.ts`.

---

## 3. `scripts/start-car.bat` (NUEVO, raíz del repo — el directorio `scripts/` no existe aún, hay que crearlo)

Contenido exacto (ASCII puro para evitar problemas de codepage de la consola de Windows; usa `call` para que el `errorlevel` de npm vuelva al batch; `if errorlevel 1` = código de salida ≥ 1, que es lo que devuelve npm si el build falla):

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

Puntos de contrato CA3 cubiertos: referencia los scripts npm reales (`build`/`start` del workspace `@deepdeepcar/backend`, confirmados en el SPEC); aborta visiblemente (`[ERROR]` + `pause` + `exit /b 1`) si `npm run build` devuelve ≠0, sin llegar a `npm start`; no requiere admin.

---

## 4. `docs/RUN_IN_CAR.md` (NUEVO) — estructura y comando de firewall

Estructura de secciones:

1. **Título + una frase**: cómo usar DeepDeepCar dentro del coche (backend en el portátil, tablet como pantalla en la misma red).
2. **Requisitos previos**: portátil con el repo y `npm install` hecho; dongle BLE Vgate emparejado; tablet con navegador; ambos en la misma red Wi-Fi (hotspot del portátil o router del coche).
3. **Paso único de firewall (manual, una sola vez)** — aviso explícito de que **lo ejecuta el usuario**, en una consola/PowerShell **como Administrador**, porque modifica configuración de seguridad del sistema. Comando exacto a documentar (NO ejecutado por el agente):
   ```
   netsh advfirewall firewall add rule name="DeepDeepCar backend (TCP 3000)" dir=in action=allow protocol=TCP localport=3000
   ```
   Incluir también, como referencia, cómo revertirlo:
   ```
   netsh advfirewall firewall delete rule name="DeepDeepCar backend (TCP 3000)"
   ```
   Nota: si `PORT` se cambia por variable de entorno, ajustar `localport` al mismo valor.
4. **Arrancar en el coche (flujo RF4)**: doble clic en `scripts\start-car.bat` desde el Explorador → esperar a `Build OK` → leer en la consola las líneas `http://<IP>:<port>`.
5. **Conectar la tablet**: unir la tablet a la misma Wi-Fi; abrir en su navegador la URL de LAN impresa (p.ej. `http://192.168.1.42:3000`), no la de `localhost`; verificar que carga la UI y permite conectar dispositivo / leer sensores (CA4, verificación manual del usuario).
6. **Resolución de problemas**: la tablet no carga → revisar que el paso de firewall se hizo y que ambos están en la misma red; el `.bat` se cierra tras `[ERROR]` → el build falló, leer el error; múltiples IPs impresas → usar la de la interfaz Wi-Fi activa.

## 5. `README.md` (MODIFICADO)

Añadir un enlace a la nueva guía, bajo una sección de uso/despliegue: `Uso dentro del coche (acceso LAN + lanzador): ver docs/RUN_IN_CAR.md`.

---

## Lista exacta de archivos a crear/modificar

| Archivo | Acción | Responsable |
|---|---|---|
| `packages/backend/src/infrastructure/network_interfaces.ts` | NUEVO | Dev |
| `packages/backend/src/main.ts` | MODIFICADO (solo dentro del guard `if (require.main === module)`) | Dev |
| `packages/backend/tests/unit/network_interfaces.test.ts` | NUEVO | Tests |
| `scripts/start-car.bat` | NUEVO (crear también el directorio `scripts/`) | Dev |
| `docs/RUN_IN_CAR.md` | NUEVO | Docs |
| `README.md` | MODIFICADO (enlace a la guía) | Docs |

---

## Riesgos y mitigaciones (coste trivial)

- **`family` string vs numérico entre versiones de Node**: las typings de Node declaran `family: string`; filtramos por `=== 'IPv4'`. Mitigación ya aplicada en el contrato: los mocks de Tests usan `family: 'IPv4'` (no `4`).
- **Valores `undefined` en el Dict de `os.networkInterfaces()`**: `NodeJS.Dict` admite `undefined` por clave. Mitigación en el contrato de `listLanIpv4Addresses`: omitir entradas `undefined` antes de iterar.
- **`.bat`: control no retorna sin `call`**: invocar `npm` (que es `npm.cmd`) sin `call` transferiría el control y no evaluaría `errorlevel`. Mitigación ya en el contrato: `call npm ...` + `if errorlevel 1`.
- **Acentos/UTF-8 en la consola de `.bat`**: mitigación: contenido ASCII puro.
- **CA5 (no romper tests existentes)**: el cambio en `main.ts` está confinado al callback de `listen()` bajo el guard de entrypoint, que `supertest` nunca ejecuta; `createApp()` queda intacto.
