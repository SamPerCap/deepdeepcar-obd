# Catalog warning and danger thresholds

Source of truth: the `thresholds` field of each entry in `packages/mobile/src/infrastructure/obd_standard_catalog.json`, `vag_did_catalog.json` and `obdb_did_catalog.json` (SPEC 0059), validated with zod (`sensor_catalog_schema.ts:catalogThresholdsSchema`: ordered limits and mandatory `basis`). This document summarizes that data; if they disagree, the JSON wins.

## How a reading is classified

`core/value_objects/threshold_bands.ts:classifyBands`. Inclusive limits:

- value >= high danger or <= low danger: **Problema** (Problem);
- value >= high warning or <= low warning: **Revisar** (Check);
- inside: **Correcto** (OK);
- sensor without thresholds, or without data: **No disponible** (Not available). Never "Correcto" by default.

The control module voltage (PID 42) carries no numbers in the JSON: it takes them from the alternator profile chosen in Settings (`voltage_profiles.ts`, `threshold_bands.ts:voltageBands`). Conventional: 12.0 / 12.4 / 14.8 / 15.2 V. Smart alternator: 11.8 / 12.2 / 15.0 / 15.6 V (unverified in the car).

The overheating alert (`alert_engine.ts:ALERT_THRESHOLDS.overheatC`) uses the same danger limit as PID 05; a test checks it. The battery and coolant cards on the home screen (`home_summary.ts:healthCardFromReading`) also read these thresholds.

## Plain-language normal range (SPEC 0056)

The "Valor normal" text on the Explorer detail card and the Live sensor modal is generated from these same thresholds by `lib/sensor_meaning.ts:normalRangeText` (PID 42 from the voltage profile), so it can never disagree with the traffic light. Entries without thresholds may carry a hand-written `typical` text instead; the schema test forbids `typical` on an entry that has thresholds.

## Table (low danger / low warning / high warning / high danger)

| Code | Sensor | Limits | Rationale |
|---|---|---|---|
| PID 05 | Coolant temperature | — / — / 105 / 108 °C | Modern engine thermostat: 85-105 °C while running (thermal management maps reach ~105 °C at partial load). From 108 °C, overheating is likely. No low limit: a cold engine is not a fault. |
| PID 06 | Short Term Fuel Trim Bank 1 | -20 / -10 / 10 / 20 % | Short-term mixture correction: ±10 % is considered normal in diagnostic practice; from ±20 % the ECU is near its correction limit (vacuum leak, injector, sensor). |
| PID 07 | Long Term Fuel Trim Bank 1 | -20 / -10 / 10 / 20 % | Long-term mixture correction: ±10 % normal; ±20 % usually coincides with DTC P0171/P0172 (lean/rich mixture). |
| PID 08 | Short Term Fuel Trim Bank 2 | -20 / -10 / 10 / 20 % | Short-term mixture correction (bank 2): same criterion as bank 1, ±10 % warning and ±20 % danger. |
| PID 09 | Long Term Fuel Trim Bank 2 | -20 / -10 / 10 / 20 % | Long-term mixture correction (bank 2): same criterion as bank 1, ±10 % warning and ±20 % danger. |
| PID 0C | Engine speed | — / — / 6000 / 7000 rpm | Engine speed: 6000 rpm is the high zone on almost all road petrol engines and 7000 rpm exceeds the cut-off of most. A diesel cuts out earlier (~4500-5000 rpm): for it these limits warn late, never falsely. |
| PID 0F | Intake air temperature | — / — / 60 / 75 °C | Intake air: ambient + 10-30 °C while running. Above 60 °C indicates heat build-up (stopped when hot, intercooler); from 75 °C the ECU cuts timing advance and there is a knock risk. |
| PID 2F | Fuel level | 5 / 12 / — / — % | Fuel level: below ~12 % the reserve light comes on in most cars; below 5 % the pump may draw air and overheat. |
| PID 42 | Control module voltage | voltage profile | Control module voltage: the limits come from the alternator profile chosen in Settings (conventional or smart), see core/constants/voltage_profiles.ts. |
| PID 5C | Oil temperature | — / — / 130 / 140 °C | Engine oil: 90-120 °C normal; above 130 °C conventional oil loses viscosity and from 140 °C it degrades quickly (usual criterion of lubricant manufacturers). |
| PID 3C | Catalyst temperature B1S1 | — / — / 850 / 950 °C | Three-way catalyst: works at 400-800 °C; above 850 °C there is thermal risk (misfire, rich mixture) and from ~950 °C the substrate is damaged. |
| PID 3D | Catalyst temperature B2S1 | — / — / 850 / 950 °C | Catalyst (bank 2, sensor 1): same criterion as 3C. |
| PID 3E | Catalyst temperature B1S2 | — / — / 850 / 950 °C | Catalyst (bank 1, sensor 2): same criterion as 3C. |
| PID 3F | Catalyst temperature B2S2 | — / — / 850 / 950 °C | Catalyst (bank 2, sensor 2): same criterion as 3C. |
| DID 0093 | HVAC refrigerant pressure | — / — / 18 / 25 bar | High-side pressure of the HVAC circuit (R1234yf): 10-18 bar in normal operation; more than 25 bar indicates a clogged condenser or overcharge. Same limits as the gauge before SPEC 0032. |
| DID 11BD | Oil temperature (engine ECU, OBDb) | — / — / 130 / 140 °C | Same criterion and limits as PID 5C (same physical quantity read through UDS 22 11BD). |

## Deliberately without thresholds

These PIDs show "No disponible" as their state because there is no generic criterion valid for any car:

- **Calculated load (04)** and **throttle (11)**: 100 % at full throttle is normal; a high value is only abnormal in context (idle), which the catalog does not know.
- **Speed (0D)**, **MAF (10)**, **intake pressure (0B, 43)**, **fuel and rail pressure (0A, 22, 23, 47)**: they depend on the engine and speed.
- **Ambient temperature (46)** and **barometric pressure (33)**: they belong to the environment, not the car.
- **Lambda sensors (14-1B, 24-2B)**: they oscillate by design; their diagnosis is that of the monitors (PID 01/41), not a fixed threshold.
- **Ignition advance (0E)**, counters, times and flags: they are not health measurements.
