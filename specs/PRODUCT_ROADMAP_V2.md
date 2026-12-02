# Roadmap v2 — from "shows PIDs" to "diagnoses the car"

Date: 2026-11-28. Complements `ANDROID_MOBILE_ROADMAP.md`. One row = one SPEC = one session.

Headline: *"Know what's wrong with a car before buying it or taking it to the ITV (Spanish roadworthiness test), with a 15 € adapter."*

## Principles

- Read-only: modes 01, 02, 03, 07, 09. **Never** mode 04 (clear DTCs) nor UDS writes.
- Everything on-device and offline; diagnostic logic in pure TS modules (`core/` + `application/`), testable without hardware.
- Thresholds and formulas documented in the SPEC (explainable, not a black box).
- Private repo. Future publication = a new clean repo, without VIN, GPS or real traces.

## Order

| # | SPEC | What | Depends on | Reuses |
|---|------|-----|------------|-----------|
| 0 | — | `/project-onboard` (there is no `PROJECT_MAP.md`) | — | — |
| 1 | 0044 | Session recording (timestamps, JSONL in SQLite, export) + replay mode | 0 | `expo-sqlite`; format compatible with ELM327-emulator |
| 2 | 0045 | Robust ELM327 parser: property tests (NO DATA, SEARCHING..., multi-frame, BLE garbage) | 1 (traces as seeds) | `fast-check` |
| 3 | 0046 | DTC reading: modes 03/07 + freeze frame (02) + offline DTC catalog | 2 | Generic SAE J2012 list (P0xxx); verify the source's license |
| 4 | 0047 | Readiness monitors + pre-ITV (PID 01, 41, MIL) | 3 | — |
| 5 | 0048 | Used-car check (PIDs 0x30, 0x31, 0x4D, 0x4E + monitors) | 4 | — |
| 6 | 0049 | Guided health check (battery/alternator, thermostat, fuel trims) with traffic light | 2 | `simple-statistics` |
| 7 | 0050 | Live alerts (overtemperature, voltage, cold engine) | 6 | Expo notifications |
| 8 | 0051 | Instantaneous consumption and trip cost (PID 0x10 if it exists, otherwise speed-density) | 1 | — |
| 9 | 0052 | Per-start baseline + drift detection (EWMA/CUSUM, robust z) | 1, 6 | own code (~40 lines) |
| 10 | 0053 | Exportable PDF report/share (3-6) | 5, 6 | `expo-print` + `expo-sharing` |

## Open problems and doubts

1. **Exact Ibiza engine** (1.0 MPI 75/80 CV, 1.0 TSI 95/110 CV...): speed-density needs the displacement and whether it is turbo. With a turbo the VE error will be high; validate against real refuels (requires 0044).
2. **PID 0x10 on EA211**: even without a physical MAF, the ECU may report it as calculated. Confirm with discovery in the car before designing 0051.
3. **DTC catalog**: the generic P0xxx descriptions are public, but many lists on the web are copyrighted; the manufacturer texts (P1xxx VAG) are proprietary. Write own descriptions.
4. **Severity of each DTC** ("can I keep driving?") is own judgment: include a disclaimer in the UI.
5. **Pre-ITV**: the Spanish ITV checks the MIL and the DTCs via OBD on recent vehicles; confirm the current procedure before promising "it would pass the ITV".
6. **ELM327 clones**: SPEC 0045 must include timeouts and retries; the Vgate is reliable, others are not.
7. **Specs in `active/` not closed** (0011, 0017): decide whether to close them or leave them partial before opening 0044.
8. **Numbering gaps** in backlog (0041, 0042 in `completed/`?): sanity check when creating each SPEC (§9).
9. **Persistence of personal data**: the recorded traces contain the VIN (mode 09); anonymize on export from day 1.

## Out of scope

Accounts, cloud, maps/GPS, curated multi-brand beyond the catalog, clearing DTCs, driving scoring.
