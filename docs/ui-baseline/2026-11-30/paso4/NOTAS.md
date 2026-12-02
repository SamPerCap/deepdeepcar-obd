# UI paso 4: Explorador de PIDs/DIDs

Emulador `ddc34` (API 34, pixel_6), build **release** de esta rama (`scripts/build-apk.ps1`, la app instalada lleva el bundle embebido), simulador «Coche sano» y discovery lanzado desde Ajustes («25 sensores encontrados»).

| Fichero | Qué es |
|---|---|
| `home-entrada-healthy.png` | Home desplazada: botón «Explorar datos del coche» bajo «Ver telemetría en vivo» |
| `diagnostico-entrada-healthy.png` | Pestaña Diagnóstico: entrada al Explorador arriba |
| `envivo-entrada-healthy.png` | Pestaña En vivo: entrada al Explorador como cabecera de la lista |
| `explorador-healthy.png` | Explorador: contadores (281 descubiertos, 25 disponibles, 256 no compatibles), buscador, filtros y lista con valores |
| `explorador-busqueda-healthy.png` | Búsqueda «temperatura» |
| `explorador-ficha-healthy.png` | Ficha de «Temperatura refrigerante»: estado, valor, código, centralita, catálogo, fórmula, unidad, frecuencia y botones |

Estados visibles: «Lectura válida» (verde, OK), «Responde, valor no válido» (ámbar, !; p. ej. PIDs 01 y 03, que no están en el catálogo y se muestran en hex), «Descubierto, sin leer» (gris, ?) y «No compatible» (rojo, X).

Hallazgo de esta verificación: en el dispositivo el discovery fallaba siempre con `undefined is not a function`. En Hermes la respuesta del conector llega como `Uint8Array` y `ObdPidScanner` usaba `readUInt32BE`; además `toString('hex')` del DTO crudo daba «0,7,10». Corregidos los dos con bytes a mano (`obd_pid_scanner.ts`, `sensor_reader.ts:rawDto`). Los tests en Node no lo veían porque allí sí es un `Buffer`.
