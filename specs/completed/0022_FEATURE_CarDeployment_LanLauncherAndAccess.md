# SPEC: Despliegue para uso en el coche — lanzador de un clic + acceso por red local

## Nota (2026-07-12) — decisión de producto posterior
El usuario decidió que la app debe usarse en **un solo dispositivo a la vez** (portátil O tablet), nunca la pareja interconectada portátil-backend + tablet-cliente que describe esta SPEC. El código de esta SPEC **sigue siendo válido y no se ha revertido** — el lanzador y el acceso por LAN pueden seguir siendo útiles como opción — pero ya **no es la dirección de producto principal**. Que la tablet funcione de forma completamente autónoma con BLE real necesitaría investigar Web Bluetooth (no soportado en Safari/iOS) como conector alternativo al `@stoprocent/noble` actual — trabajo futuro, sin iniciar. Detalle: memoria de proyecto `project_single_device_architecture`.

## Objetivo
Permitir usar la aplicación dentro del coche desde el portátil (que ejecuta el backend real con BLE) y opcionalmente desde una tablet como pantalla cliente en la misma red local, arrancando todo con un doble clic — sin terminal, sin comandos npm, sin recompilar nada nativo.

## Problema/Contexto
La arquitectura actual (decidida en SPEC 0011) obliga a que el backend con BLE/UDS corra en el portátil — una tablet no puede hacer BLE directo con este stack. Lo que el usuario necesita no es una app nativa nueva, sino **una web self-hosted** que ya existe (`packages/backend/public/`, servida por el propio Express del backend) accesible desde cualquier navegador de la red local, más una forma de arrancarla sin fricción en el coche (sin abrir VSCode ni una terminal).

Estado actual verificado en el código:
- `app.listen(config.port, ...)` (`packages/backend/src/main.ts`) ya escucha en **todas las interfaces de red** (no solo `localhost`) — no hace falta cambiar el binding.
- `CORS_ORIGIN` por defecto es `*` (`config.ts`) — ya permisivo para acceso desde otro dispositivo.
- Ya existen los scripts `npm run build --workspace @deepdeepcar/backend` (compila `dist/`) y `npm start --workspace @deepdeepcar/backend` (`node dist/main.js`) — el pipeline de producción ya funciona, solo falta empaquetarlo en un lanzador de un clic.
- **No existe** ningún mecanismo que informe al usuario de la URL de red local (`http://<IP-LAN>:3000`) a la que conectarse desde la tablet — hoy solo se ve en `localhost`.

## Requisitos Funcionales
- [x] RF1: Lanzador de un clic para Windows (`scripts/start-car.bat`, doble-clic desde el Explorador): ejecuta `npm run build --workspace @deepdeepcar/backend`, y si el build tiene éxito, arranca `npm start --workspace @deepdeepcar/backend`; si el build falla, muestra el error y **no** arranca un `dist/` obsoleto/roto. (verificado por Dev: archivo existe, referencia los scripts npm correctos)
- [x] RF2: Al arrancar, el backend loguea (consola, vía el `logger` de winston ya existente) todas las URLs de red local donde está accesible — `http://<IP>:<port>` por cada interfaz IPv4 no-loopback activa (Wi-Fi, Ethernet), además de `http://localhost:<port>`. Usa `os.networkInterfaces()` (Node core, sin dependencia nueva). (verificado por CA1/CA2: tests automáticos pasan)
- [x] RF3: Documentar (README/nuevo doc) el paso manual único de firewall de Windows necesario para que otro dispositivo alcance el puerto — **Claude no ejecuta este paso**, solo lo documenta con el comando exacto, porque modificar el firewall es una configuración de sistema/seguridad que le corresponde decidir y ejecutar al usuario. (completado: docs/RUN_IN_CAR.md sección "Paso 1")
- [x] RF4: Documentar (mismo doc) el flujo de uso en el coche: arrancar el lanzador en el portátil, conectar la tablet a la misma red Wi-Fi (hotspot del portátil o router del coche si existe), abrir la URL de LAN impresa en la consola desde el navegador de la tablet. (completado: docs/RUN_IN_CAR.md secciones "Paso 2" y "Paso 3")
- [x] RF5: La UI servida es la misma para portátil y tablet — no se crea ninguna vista o modo distinto por dispositivo; solo se valida que sea usable táctil (los controles ya son botones/enlaces estándar, sin hover-only, per SPEC 0006/0012). (verificación manual del usuario, RF/CA de UI ya cubiertos en SPECs anteriores)

## Requisitos No-Funcionales
- Cero dependencias nuevas (usa `os` de Node core para listar interfaces).
- El lanzador no debe requerir permisos de administrador (build + start normales) — solo el paso de firewall (RF3) es manual y aparte, documentado, no automatizado.
- No afecta el modo desarrollo existente (`npm run dev`) ni los tests.

## Criterios de Aceptación
- [x] CA1: `os.networkInterfaces()` filtrado a IPv4 no-internas devuelve el listado esperado ante interfaces mockeadas (con Wi-Fi activa, con solo loopback, con múltiples interfaces) — test unit puro sobre la función de filtrado. (✓ pasa: 10 tests en network_interfaces.test.ts)
- [x] CA2: El log de arranque incluye una línea `http://<IP>:<port>` por cada interfaz no-loopback detectada, más `http://localhost:<port>` — test unit sobre la función de formateo de URLs (sin necesidad de un `listen()` real). (✓ pasa: 10 tests en network_interfaces.test.ts)
- [x] CA3: `scripts/start-car.bat` existe, referencia los scripts npm reales (no comandos inventados), y aborta visiblemente si `npm run build` devuelve código de salida distinto de 0 (revisión manual del script, no automatizable en Jest). (✓ revisión manual: comando `call npm run build` + `if errorlevel 1` verificados, ASCII puro, no-admin)
- [ ] CA4: (manual del usuario con hardware) Con el firewall configurado, una tablet en la misma red Wi-Fi carga la URL impresa y puede conectar un dispositivo/leer sensores igual que desde el portátil. (pendiente: verificación en el coche con tablet real — no testeable headless)
- [x] CA5: Ningún test existente se rompe (el cambio en `main.ts` solo añade logging al arrancar, no toca `createApp()` ni ninguna ruta). (✓ pasa: 52/52 suites, 517 tests, todos en verde)

## Restricciones Arquitectónicas
- El cambio de logging de IPs vive junto al entrypoint (`main.ts`, dentro del bloque `if (require.main === module)`), no en `createApp()` — mantiene `createApp()` libre de side-effects para los tests (`supertest`), tal como ya documenta el comentario existente del archivo.
- La función pura de filtrado/formateo de interfaces (testeable) se separa del `console.log`/`logger.info` (side-effect) — mismo patrón render-puro + wiring-IO ya usado en el resto del front (SPEC 0014).
- No se modifica el firewall, no se crean reglas de red, no se toca ninguna configuración de sistema — eso queda fuera del alcance de lo que el agente ejecuta (ver Nota de seguridad).

## Nota de seguridad (por qué el firewall es manual)
Añadir una regla de firewall de Windows (`netsh advfirewall firewall add rule ...`) modifica la configuración de seguridad del sistema. Por las reglas de este entorno, esa es una acción que el agente no ejecuta de forma autónoma — se documenta el comando exacto para que el usuario lo revise y lo ejecute él mismo, una sola vez.

## Archivos Afectados (previsto)
- `packages/backend/src/main.ts` (MODIFICADO — log de URLs de LAN al arrancar, dentro del guard de entrypoint)
- `packages/backend/src/infrastructure/network_interfaces.ts` (NUEVO — función pura de filtrado/formateo, testeable)
- `packages/backend/tests/unit/network_interfaces.test.ts` (NUEVO)
- `scripts/start-car.bat` (NUEVO — lanzador de un clic, raíz del repo)
- `docs/RUN_IN_CAR.md` (NUEVO — pasos de firewall + flujo de uso en el coche)
- `README.md` (MODIFICADO — enlace a `docs/RUN_IN_CAR.md`)

## Dependencias / orden
- No depende de las SPECs 0018-0021 (UI REVLINK) — es ortogonal, funciona igual con la UI actual o con la rediseñada cuando esté lista. Puede orquestarse en cualquier momento.
- Depende únicamente de que el pipeline de build/start ya existente (`npm run build`/`npm start`) siga funcionando (ya verificado tras la migración a npm, ver commit "Adopt npm as the official package manager").

## Esfuerzo Estimado
- [X] S (horas, no llega a 1 día completo) — es scripting + una función pura + documentación, sin tocar dominio ni lógica de negocio.

## Notas de calibración prompt-score (autoevaluación)
- Claridad 9 (objetivo de una frase, sin ambigüedad tras la reconciliación con el usuario) · Especificidad 9 (contratos exactos: qué archivo, qué función, qué comando de firewall) · Contexto 9 (explica por qué la tablet no puede ejecutar el backend, qué ya existe vs qué falta) · Accionabilidad 9 (100% orquestable sin hardware, sin dependencias externas) · Alcance 9 (S bien acotado, un solo propósito). **Score ≈ 9.0/10 → PASA.**
