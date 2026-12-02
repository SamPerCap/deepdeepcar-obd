# Step 3 — History tab (2026-11-30)

Emulator `ddc34`, **release** build of this branch (`build-apk.ps1`, installed with `adb install -r`; the APK installed before was a release one and did not load JS from Metro). Data generated with the simulator: Settings → "Grabar sesiones" and "Modo demo" on → Home → "Más escenarios" → "Testigo encendido" → "Leer averías" on Home and "Leer" on Diagnostics.

| File | What it is |
|---|---|
| `historial-vacio.png` | Empty state with a link to the demo/simulator (installation without data) |
| `historial-lista.png` | "Hoy" (Today) timeline: 2 fault readings (Home and Diagnostics) and the recording |
| `detalle-averias*.png` | P0301/P0420 with severity, ECU and freeze frame; export PDF and delete |
| `detalle-grabacion*.png` | Replay in 30 s (three "+10 s"): position, synchronized values and per-PID charts |

Not captured: **health check** and **PDF report** in History. The simulator starts driving and Diagnostics disables the check ("detén el coche"); the report opens the system share sheet. Both are saved and shown according to the tests (`history_repository.test.ts`, `HistoryDetailScreen.test.tsx`), but have not been checked on the device.

Observations: the chart scales the X axis by number of readings, not by time; with irregular readings it is not proportional. "Régimen" shows decimals (781.25 rpm).
