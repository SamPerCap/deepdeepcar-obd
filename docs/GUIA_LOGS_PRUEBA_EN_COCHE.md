# Quick guide: capturing and exporting logs on a test drive

For tests with the Vgate connected to the Ibiza (or any car). Goal: every failure arrives with its context (when, which request, what the ECU answered).

## Before leaving

1. **"Ajustes" (Settings) → "Grabación de sesiones" (Session recording): on** (SPEC 0044). This way each connection saves the full ELM327 trace (tx/rx with timings) and the logs carry their `sessionId`.
2. Optional: delete old traces from Settings so the export picks up today's (the **latest** recording is exported).

## During the test

- Connect, and use the app normally: Home, Telemetry, **"Salud del coche"** (car health: faults, pre-ITV, second-hand, check, trip).
- If something fails, **note the approximate time and what you were doing** (screen and button). The logs have timestamps; with that the exact point can be found.
- There is no need to reproduce it twice: every request is recorded (`elm327_io`, `#requestId`, text sent and received, duration), as well as timeouts, retries (`retrying request`), unparseable responses (with `rawHex`), validation rejections (`schema validation failed`), diagnostic decisions (`decision …`: rule, measured value, threshold, result) and uncaught errors (`global`).

## When finished

1. Menu → **"Registros"** (Logs). Filter by `Error`/`Warn` to see at a glance what failed.
2. Tap **"Exportar diagnóstico"** (Export diagnostics): it generates a single `ddc-bundle-<ts>.json` with:
   - all retained logs (up to 20,000 rows or 3 days), in chronological order;
   - the latest session recording (`ddc-trace` trace).
   Everything **anonymized**: VIN and ECU serial number masked, adapter MAC removed, no absolute time in the trace. The VIN response is not even written to the per-request log.
3. Share it through the Android share sheet (email, Drive, Telegram…) together with your time/action notes.

## What to look at in the file

- `logs[].meta.sessionId` groups everything from one connection; `meta.connection` gives the state (connecting/connected/idle).
- `tag: "elm327_io"` + `meta.requestId`: exact sequence of requests. A `warn` with `error: "TimeoutError"` followed by `retrying request` is a recovered timeout; if there is no later response, the request failed.
- `tag: "elm327_connector"`, `response rejected by codec`: the ECU/adapter answered something that could not be interpreted; `rawText` shows what arrived.
- `trace.trace.frames`: the same bytes with relative `tMs`, replayable in demo/replay mode.

## If the app closes by itself

The error is recorded as `fatal uncaught error` before closing (if the process manages to write it). Reopen the app, go to "Registros" and export anyway.


## Testing without a car or adapter: ECU simulator

"Ajustes" → "Modo demo" (demo mode) on → "Simulador de ECU" (ECU simulator). Each button connects to a simulated ECU (1.0 TSI engine, speed-density, no MAF) that loops through a 5-minute cycle (idle, city, motorway with turbo). For the first 4 s the engine is off with the ignition on, and at second 4 it starts, to test the resting voltage and the drop on starting.

| Scenario | What the app should show |
|---|---|
| Healthy car | All green, no faults |
| Air intake leak | LTFT ~+14 %, P0171 pending |
| Weak battery | ~11.9 V at rest, strong drop on starting, voltage alert |
| Overtemperature | Coolant up to ~112 °C, alert |
| Codes cleared recently | Second-hand in red (incomplete monitors, 12 km since clearing) |
| Warning light on | P0301 confirmed + freeze frame, P0420 pending, MIL |

With "Grabar sesiones" (record sessions) on, the simulated session is also recorded. Limits: the values are plausible but not calibrated against the real car, and manufacturer DIDs (UDS 0x22) always answer `7F 22 31`. In the logs, the simulator appears with the `sim_ecu` module, with each request and its response.
