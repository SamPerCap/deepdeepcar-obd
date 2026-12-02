# Step 2 — navigation with 5 tabs (2026-11-30)

Emulator AVD `ddc34` (as in the baseline), **release** APK from `.\scripts\build-apk.ps1 -SkipChecks` (bundled JS, no Metro or LogBox). Simulator scenario `mil_on`: Home ("Inicio") → "Más escenarios" → "Testigo encendido", then Diagnostics → "Leer".

| File | Tab |
|---|---|
| `1-inicio.png` | Home, connected after returning from Settings (the session is kept when switching tabs) |
| `2-envivo.png` | Live (TelemetryAdvanced; the Dashboard detail is stacked on top) |
| `3-diagnostico.png` | Diagnostics: "Averías" group with P0301/P0420 read, stopped; "Salud del coche" below |
| `4-historial.png` | History: empty state (built by step 3) |
| `5-ajustes.png`, `5-ajustes-desarrollador.png` | Settings: Devices at the top, recording/demo, "Desarrollador" with Logs and BLE Diagnostics |

Changes with respect to the baseline that can be seen here:

- The simulator starts **parked** (180 s at idle, `vehicle_model.ts:PARKED_IDLE_S`) and then drives: "Leer" and "Empezar" no longer appear disabled on connecting.
- After NRC 0x31 or NO DATA a PID/DID is no longer requested from the bus during the session (`sensor_reader.ts:isUnsupportedResponse`).

Unverified in the emulator: entering driving mode after the 180 s (covered by `driving_mode` and `TelemetryAdvancedScreen` tests).
