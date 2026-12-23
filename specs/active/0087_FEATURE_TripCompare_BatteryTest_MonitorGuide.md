# SPEC 0087 — Compare two trips, guided battery test, emission monitor guide

Status: active 2026-12-23 · Estimated effort: M (1-2 days) · Depends on: 0047 (readiness), 0049 (health check, voltage profiles), 0069 (trips), 0079 (corrections), 0084 (packed reads)

## Objective

Block 4 of the improvement plan drawn up after studying Caruspex (MIT, https://github.com/SenseiIssei/Caruspex). Ideas only; no code was copied. Three questions the app cannot answer today:

1. «Does the car behave differently from last week?» Trips are stored, but nothing compares two of them. Drift (SPEC 0052) follows four health-check values over many checks; it does not look at trips.
2. «Will the battery start the car this winter?» The health check measures rest and charging, never the start itself.
3. «Why does the car still say its self-tests are not complete before the ITV, and what do I do?»

## Scope reconciliation

| Deterministic, done and tested here | Needs the car (manual user verification) |
|---|---|
| Comparison logic, decoding of stored trips, screen | Whether the differences found make sense to the driver |
| Battery rules, step sequence with a simulated car, cancel and link loss | Real `AT RV` rate and accuracy, adapter behaviour while cranking |
| Monitor list and texts from PID 01 | Which driving completes each monitor on this car |

`FEATURES.preItv` stays off (user decision 2026-11-28). The monitor guide is a section of its own: it gives no pre-ITV verdict.

## Requirements

### A. Trip comparison
- **RF1 — Operating bins** (`lib/trip_compare.ts`): each sample gets the engine speed, road speed and load read nearest in time, at most `PAIR_MAX_GAP_MS` (3 s) away; without all three it is dropped. Bins: stationary, or rpm (<1500, 1500-2200, >2200) x speed (<50, 50-90, >90 km/h) x load (<35, 35-65, >65 %). Cold (<70 °C) and warm engine are separate bins; coolant moves slowly, so its gap is 60 s. Engine off is dropped.
- **RF2 — Enough data or no answer**: a bin counts with at least 5 samples in each trip, samples of one signal closer than 5 s counting once (a burst is one observation). A signal needs 2 shared bins; otherwise it is listed as «sin datos suficientes», never as a difference.
- **RF3 — Difference**: mean over the shared bins (weight = the smaller count), divided by the larger of the spread inside the bins and the smallest difference worth mentioning for its unit. It is a difference from 1 on, when at least 80 % of the weight points the same way. Otherwise «sin diferencia clara».
- **RF4 — Decoding**: the current catalog decodes both trips (a formula fixed between them must not look like a change in the car), with the vehicle corrections of SPEC 0079. Values outside the catalog range are dropped. The axes, the accelerator pedal (the driver, not the car), wheel speeds, counters, fuel and oil level, states and codes without a formula are not compared.
- **RF5 — Screen** `TripCompare`, reached from Datos → Historial («Comparar viajes»): list of finished trips, pick two, older one always first. It says what differs, not why.

### B. Battery test
- **RF6 — Source**: `AT RV` (`Elm327DeviceConnector.readSupplyVoltage`), answered by the adapter without the ECU, so it can still answer while cranking. Fallback PID 42. One source for the whole test. At rest both are read; more than 0.5 V apart, nothing is reported as good.
- **RF7 — Steps** (`application/services/battery_test_service.ts:runBatteryTest`): rest (ignition on, engine off) → start now → idle → idle with consumers. One transport operation per read, `interactive` priority; while waiting for the start one read is always queued ahead, so live telemetry does not slip in between, and alerts still can.
- **RF8 — Rest**: median with the engine confirmed stopped; profile thresholds, +0.1 V for AGM. Stopped for less than 2 h, or above 12.9 V: surface charge, so a good value is «No disponible»; a low one still counts.
- **RF9 — Cranking**: a dip is at least 1 V under rest. No dip seen: not measured. The lowest reading is an upper bound of the real minimum, so a low one is reported (<10 V amber, <8.5 V red), and a high one is good only with 3 readings inside the dip, none failed and none more than 250 ms apart, edges included. Otherwise not measured.
- **RF10 — Charging**: smart charging applies with the smart alternator profile or an EFB/AGM battery. There a low voltage alone is never an alarm: 13.2 V seen in either step proves charging; otherwise the result is inconclusive, and amber only if, with consumers on, it is under the profile minimum and also 0.3 V under rest.
- **RF11 — Interruptions**: cancel saves nothing. Link loss keeps what was measured. An adapter reset (`LV RESET`, banner, or echo back on) ends the test and asks to reconnect. Leaving the screen stops timers and reads. The test cannot run while driving.

### C. Monitor guide
- **RF12** (`lib/monitor_guide.ts`, `components/MonitorGuideSection.tsx`): reads PID 01 of the engine ECU, lists the incomplete monitors, what each checks and the driving that usually completes it, cold-start ones first. Petrol only; on a diesel it lists them without driving advice.
- **RF13**: says it is general guidance that varies by car, to keep to the limits and traffic, and to read it before setting off. Hidden while driving. It never suggests clearing codes, and warns that clearing them or disconnecting the battery resets the monitors.

## Thresholds and their reasons

None is proven on this car.

| Value | Reason |
|---|---|
| Pairing gap 3 s | Rpm is read about every 1.4 s and speed every 3 s: the nearest one is normally closer than that |
| 5 samples, 2 bins, 5 s spacing | Chosen on four real trips: signals read every 8 s can be compared between two 15-20 min trips, those read once a minute cannot |
| Effect 1, 80 % | Idea from Caruspex: more than the signal moves anyway, and the same way nearly everywhere |
| Rest 12.4 / 12.0 V, charging | Existing voltage profiles |
| Dip 1 V | A starter takes well over 100 A; a smaller drop is ignition, lamps or the edge of the start |
| Cranking 10 / 8.5 V | 9.6 V is the usual limit of a workshop load test, harder than a start: 10 V leaves margin, 8.5 V is clearly under it |
| 250 ms | Cranking lasts under a second: with longer gaps the lowest part can fall between two reads |
| 13.2 V | Above what a resting 12 V battery holds, so only an alternator keeps it there |

## Acceptance criteria

- [x] **AC1** Same car, different driving mix: no difference reported. A shift inside the same bins is reported with its sign.
- [x] **AC2** No shared bins, too few samples, one shared bin or a burst: «sin datos suficientes».
- [x] **AC3** Pairs further apart than 3 s are dropped; cold and warm are never mixed.
- [x] **AC4** Both trips decoded with the current catalog; payloads longer than the formula decode correctly.
- [x] **AC5** Screen: pick two trips, see differences, unclear and insufficient signals; fewer than two trips explained.
- [x] **AC6** Missed, sparse or failed cranking reads are never green; a low one is reported.
- [x] **AC7** Smart charging: low voltage alone never amber or red; conventional alternator still flagged; overcharge flagged on both.
- [x] **AC8** Recently stopped engine, surface charge or disagreeing sources: rest never green.
- [x] **AC9** The sequence runs against a simulated car; cancel, link loss, adapter reset, engine already running and never started end cleanly, with no timer left on unmount.
- [x] **AC10** Monitor guide: incomplete monitors only, cold start first; diesel, none reported and all complete handled; disclaimer always shown.
- [ ] **AC11 — manual user verification:** battery test on the car: `AT RV` answers, its rate while cranking, whether the adapter resets, and the values against a multimeter.
- [ ] **AC12 — manual user verification:** comparison of two real trips on the phone: readable, and quick to open.
- [ ] **AC13 — manual user verification:** the monitor guide shows the same incomplete monitors as another scan tool.

## Out of scope

- Database changes, PDF report and History entries for the battery test. Its values do not feed the drift baseline: another source and other conditions.
- Changing the pre-ITV switch, clearing codes, comparing more than two trips.
- Battery DIDs of unit 710 (state of charge, rest voltage): meaning and scale not confirmed.

## Closing notes

Prompt-score, self-assessed: clarity 2, specificity 2, context 2, actionability 1.5, scope 1.5 = 9/10 (threshold 7).

- Local check on four real trips (nothing from them is in the repository): each comparison takes about 10 ms on the computer, without loading. 12-14 signals can be compared, 31-33 say «sin datos suficientes»: with the present read rate, only fast and pinned signals are read often enough. Accelerator pedal differences showed up and led to leaving the pedal out.
- With one read every 0.2-0.7 s, a healthy start will nearly always come out as «No disponible»: RF9 asks for 250 ms. That is intended. A low reading is still reported.
- SPEC 0049 left `AT RV` out so as not to mix AT commands into the read queue. Here it is one operation of that same queue, only during this test.
- Screen layout was not seen on a device: only rendered in tests.

## Closing notes for integration

**`.claude/PROJECT_MAP.md`, header:** 2026-12-23 · SPEC 0087 (compare two trips under like conditions, guided battery and cranking test with `AT RV`, guide to the emission monitors).

**Routing table rows:**

| Task | Entry | Also | Do not |
|---|---|---|---|
| Compare two trips (SPEC 0087) | `lib/trip_compare.ts:compareTrips` (`operatingBin`, `PAIR_MAX_GAP_MS` 3 s, `MIN_SAMPLES_PER_BIN`, `SMALLEST_DIFFERENCE` by unit) | `services/trip_compare_service.ts:decodeTrip`/`compareStoredTrips` (current catalog, corrections, `payloadLength`), `screens/TripCompareScreen.tsx` (route `TripCompare`, from `HistoryScreen` `history-compare-trips`) | decoding with the formula stored in the trip; showing a difference for a signal without shared bins |
| Guided battery test (SPEC 0087) | `application/services/battery_test_service.ts:runBatteryTest`/`evaluateBatteryTest` | `hooks/useBatteryTest.ts`, `components/BatteryTestSection.tsx`, `infrastructure/ble/elm327_device_connector.ts:readSupplyVoltage` (`AT RV`), `core/constants/voltage_profiles.ts:BATTERY_TEST_THRESHOLDS` | a missed cranking minimum as good; holding the mutex for a whole step; feeding the drift baseline |
| Emission monitor guide (SPEC 0087) | `lib/monitor_guide.ts:buildMonitorGuide`/`MONITOR_ADVICE` | `services/health_actions.ts:readMonitors` (engine answer only), `components/MonitorGuideSection.tsx`; independent of `FEATURES.preItv` | speeds, clearing codes or using the phone while driving in the advice |

**Navigation row:** `TripCompare` is one more stacked detail. **«Coche» → Salud row:** check, battery test, monitors, used car.

**Decision:** 2026-12-23 SPEC 0087: like conditions = the same rpm, speed, load and warm/cold bin, two shared bins at least, otherwise no answer. `AT RV` is used only in the battery test. The pre-ITV verdict stays off; the monitor guide is separate.

**Debt (`ARCHITECTURE_REVIEW.md`):** battery thresholds, `AT RV` accuracy and rate, and behaviour after an adapter reset are not verified on the car (AC11).

**With SPEC 0085:** a new sensor whose unit is not in `SMALLEST_DIFFERENCE` is silently left out of the comparison; add the unit there if it should be compared.

**`docs/index.html`:** row «SPEC 0087: comparar viajes, prueba de batería y guía de autodiagnósticos» in the parent tables of 0069, 0049 and 0047. **`PROJECT_METADATA.json`:** one more active SPEC; take test counts and coverage from a run after the merge.
