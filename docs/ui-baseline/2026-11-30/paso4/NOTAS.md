# UI step 4: PID/DID Explorer

Emulator `ddc34` (API 34, pixel_6), **release** build of this branch (`scripts/build-apk.ps1`, the installed app carries the embedded bundle), "Coche sano" (healthy car) simulator and discovery launched from Settings ("25 sensores encontrados").

| File | What it is |
|---|---|
| `home-entrada-healthy.png` | Home scrolled: "Explorar datos del coche" button under "Ver telemetría en vivo" |
| `diagnostico-entrada-healthy.png` | Diagnostics tab: Explorer entry at the top |
| `envivo-entrada-healthy.png` | Live tab: Explorer entry as the list header |
| `explorador-healthy.png` | Explorer: counters (281 discovered, 25 available, 256 unsupported), search box, filters and list with values |
| `explorador-busqueda-healthy.png` | Search "temperatura" |
| `explorador-ficha-healthy.png` | "Temperatura refrigerante" detail sheet: state, value, code, ECU, catalog, formula, unit, frequency and buttons |

Visible states: "Lectura válida" (green, OK), "Responde, valor no válido" (amber, !; e.g. PIDs 01 and 03, which are not in the catalog and are shown in hex), "Descubierto, sin leer" (gray, ?) and "No compatible" (red, X).

Finding from this verification: on the device discovery always failed with `undefined is not a function`. In Hermes the connector response arrives as a `Uint8Array` and `ObdPidScanner` used `readUInt32BE`; in addition, `toString('hex')` on the raw DTO gave "0,7,10". Both fixed with manual byte handling (`obd_pid_scanner.ts`, `sensor_reader.ts:rawDto`). The Node tests did not see it because there it is a `Buffer`.
