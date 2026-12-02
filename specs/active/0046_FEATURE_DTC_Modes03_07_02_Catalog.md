# SPEC 0046 — Fault reading: modes 03/07, freeze frame (02) and own DTC catalog

Status: active (partial: AC7 pending manual verification) · Estimated effort: M (1 day) · Depends on: 0045

## Objective

Read the engine's confirmed (03) and pending (07) DTCs, freeze frame 0 (mode 02) and explain them in Spanish with an offline catalog **written by us**, with indicative severity and a disclaimer. Read-only: never mode 04.

## Requirements

- **RF1** `core/value_objects/dtc.ts`: `decodeDtcBytes`/`encodeDtc` (J2012: 2 bits system P/C/B/U, 2 bits first digit, 3 nibbles), `parseDtcResponses` (CAN with count byte = even length; legacy without count = odd; discards `0000`, deduplicates), `parseFreezeFrameDtc`, `parseFreezeFrameData`.
- **RF2** `infrastructure/dtc_catalog.json` + `dtc_catalog_loader.ts:describeDtc` (zod): ≥60 frequent generic codes with own description and severity `low|medium|high`; the rest → generic text by system/subsystem and severity `unknown`. Manufacturer P1xxx are not described (proprietary texts).
- **RF3** `application/services/dtc_service.ts:readDtcReport(requester)`: 03 → 07 → (if there is a DTC) 02 PID 02 + freeze frame PIDs. `NO DATA` = no codes; any other error of a mode is reported in `errors` and does not abort. Whitelist of read-only modes (01/02/03/07/09/0A): any other throws.
- **RF4** `Elm327DeviceConnector.sendAll` (several ECUs/lines, same retries) and `services/sensor_reader.ts:withTransport` (single point inside the mutex, P2 debt from ARCHITECTURE_REVIEW).
- **RF5** Screen `screens/HealthScreen.tsx` («Salud del coche» menu, i.e. Car health) with DTC section, freeze frame decoded by the PID catalog (`decodePidData`) and disclaimer.
- **RF6** Logging: report (stored/pending codes, freeze frame DTC, no. of errors) and each mode failure with context.

## Acceptance criteria

- [x] AC1 Round-trip `encodeDtc(decodeDtcBytes(a,b)) = [a,b]` for every pair (fast-check); examples P0301/C0123/U0100/P1234.
- [x] AC2 Multi-ECU CAN with dedup; legacy with padding; `43 00` → empty; unexpected SID throws.
- [x] AC3 Catalog validates with zod (≥60); fallback by subsystem and manufacturer.
- [x] AC4 `readDtcReport`: stored+pending without duplicates, freeze frame, no request starts with `04`.
- [x] AC5 Without DTCs it does not request freeze frame; NO DATA is not an error; a mode with CAN ERROR ends up in `errors`.
- [x] AC6 Screen: disconnected disables; shows DTCs, freeze frame and disclaimer.
- [ ] AC7 Reading on the real Ibiza (with and without a fault) — **manual user verification**.

## Affected files

`core/value_objects/dtc.ts`, `infrastructure/dtc_catalog.json`, `infrastructure/dtc_catalog_loader.ts`, `application/services/dtc_service.ts`, `infrastructure/ble/elm327_device_connector.ts`, `services/sensor_reader.ts`, `screens/HealthScreen.tsx`, `components/HealthSection.tsx`, `lib/health_view.ts`, `components/AppHeader.tsx`, `navigation/{types.ts,RootNavigator.tsx}`, `screens/{HomeScreen,SettingsScreen,LogsScreen}.tsx`.

Prompt-score: Clarity 9 · Specificity 9 · Context 8 · Actionability 9 · Scope 8 → **8.6/10 PASS**

## Closing notes (2026-11-28)

`readDtcReport` runs entirely inside a `withTransport` (up to 12 requests): live reads wait, in exchange for a coherent report. Severity is own judgment and comes with a disclaimer. Unverified in the car: the EA211's real response to 07 and to freeze frame.
