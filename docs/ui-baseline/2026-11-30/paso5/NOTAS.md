# UI step 5: connection stages and four states

Emulator `ddc34` (API 34, pixel_6), **release** build of this branch (`scripts/build-apk.ps1 -Prebuild -SkipChecks`, embedded bundle). Simulator scenarios launched from Home, under "Más escenarios".

| File | What it is |
|---|---|
| `conexion-fallo-ignition_off.png`, `conexion-fallo-reintentar-ignition_off.png` | New scenario "Contacto quitado" (ignition off): the adapter answers the AT commands and the ECU does not respond (UNABLE TO CONNECT). The first four stages show ✓, "ECU detectada" shows ✕ and the rest are pending. Below appear the last successful step, the cause in plain language and "Reintentar". |
| `conexion-etapas-healthy.png`, `conexion-etapas-weak_battery.png` | Half a second after tapping the scenario. With the simulator the connection takes less than the capture, so it already appears connected: the stages card is only visible in progress or after a failure. |
| `home-healthy.png` | After "Leer averías": "✓ Correcto · Sin averías en la última lectura". |
| `home-weak_battery.png` | Before reading: faults "? No disponible" (not shown as correct). Battery voltage "! Revisar" (at rest). |
| `home-salud-*.png` | Health cards with icon + word. |
| `historial-healthy.png`, `historial-weak_battery.png` | The fault-reading rows carry their state ("✓ Correcto · Sin códigos"). Recordings have no state. |

Not captured: the PDF report and the 2-min check with some "No disponible". The simulator starts driving and Health blocks the actions. Those cases are covered by tests (`report_html.test.ts`, `health_check_service.test.ts`).
