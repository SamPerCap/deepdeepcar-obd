# More codes and functions from the car's control units (2026-12-05)

Research note, no code. Car: Seat Ibiza 6F (MQB-A0, 2017+, petrol, manual gearbox), Vgate iCar Pro
BLE (ELM327 clone), 11-bit CAN 500 kbit/s on the OBD port. Follows `2026-12-04_sensor_sources.md`,
SPEC 0057 (multi-ECU 7E0-7E7, extended-session retry, protected DIDs) and SPEC 0059 (OBDb engine DIDs).

**What the real car told us (logs 2026-12-02..04).** 7E0 answers mode 01 and the OBDb engine DIDs
1010/102A/102B/1097/10E0/11BD/11F0/14B4/14CB (24FC rejected). The "HVAC" DIDs 0093/0001/0002 are
rejected by 7E0 with NRC 0x31. 7E1..7E7 do not answer `3E 00` (manual gearbox; the other units sit
behind the gateway on other CAN IDs). Discovery sweeps DIDs 0000-00FF plus catalog DIDs, on 7E0..7E7 only.

Legend: **[2+]** confirmed by two or more independent sources · **[1]** single source ·
**[cap 6F]** a captured response exists for a 6F (2018+) in OBDb tests · **[cap 6J]** only captures from
the previous generation (2008-2016, different platform) · **[no cap]** defined in a signalset, never captured ·
**(unverified)** inference, no source states it.

## 1. Which units exist and how to address them

### 1.1 Address map (VCDS/ODIS address word → UDS request/response CAN-ID)

On MQB the diagnostic CAN of the OBD port ends at the gateway J533, which routes physical requests to
the other buses. Every unit has its own 11-bit request/response pair. The rule:

- Engine/gearbox family 7E0..7E6: **response = request + 0x08** (what the app does today).
- **Every other unit: response = request + 0x6A** (710→77A, 714→77E, 746→7B0). Stated in openpilot
  issue #1238 ("usually request + 0x8, but for most modules + 0x6A") and implemented in opendbc as
  `VOLKSWAGEN_RX_OFFSET = 0x6a` for SRS/EPS/radar/camera. [2+]

| Addr | Unit | Request / Response | Confidence | Why it matters for us |
|---|---|---|---|---|
| 01 | Engine | 7E0 / 7E8 | [2+] | already used |
| 02 | Gearbox | 7E1 / 7E9 | [2+] | absent on this car (manual) |
| 03 | ABS / ESP | 713 / 77D | [2+] (3) | wheel speeds, brake pressure |
| 08 | HVAC (Climatronic) | 746 / 7B0 | [2+] (3) | outside/cabin temp, A/C |
| 09 | Central electrics (BCM) | 70E / 778 | [2+] (4) | few useful DIDs known |
| 10 | Park assist | 70A / 774 | [2+] | only if fitted |
| 15 | Airbag | 715 / 77F | [2+] (4) | crash counters (read-only curiosity) |
| 16 | Steering column electronics | 70C / 776 | [2+] (word mapping inferred) | — |
| 17 | Instrument cluster | 714 / 77E | [2+] (4) | odometer, oil temp, ambient, fuel? |
| 19 | Gateway J533 | 710 / 77A | [2+] (4) | 12 V battery (battery monitor) |
| 44 | Power steering | 712 / 77C | [2+] (3) | steering angle/torque |
| 5F | Infotainment | 773 / 7DD | [2+] | — |
| 65 | TPMS | 70B / 775 | [1] | only on cars with direct TPMS |
| — | Front camera | 74F / 7B9 | [2+] | only if fitted |
| — | Immobilizer 711/77B, doors 74A/7B4 and 74B/7B5, radio 718/782 | | [1] | not useful |

Sources: ODIS-extracted table (ConnorHowell/vag-uds-ids), openpilot issue #1238 (2018 Golf R scan),
mrfixpl/MQB-sniffer (ELM327 captures on a Golf 7), perkthefox/mqb_contitool, OBDb Seat-Ibiza
`hdr`/`rax` pairs (70E/778, 710/77A, 712/77C, 713/77D, 714/77E, 715/77F, 746/7B0, 74F/7B9).
Which of these units are actually fitted on *our* car is unknown until probed (presence probe
`3E 00` per unit, the same SPEC 0057 rule).

### 1.2 Gateway, reading permissions, SFD

- An ELM327 on the OBD port reaches the cluster of a Golf 7 with plain `AT SH 714`; `10 03`, `19 02`,
  `3E 00` and `22 22D1` answer positively. No unlock needed. [1, real capture: MQB-sniffer]
- SFD ("Schutz der Fahrzeugdiagnose", VAG diagnostic protection) blocks coding, adaptations, basic
  settings and output tests; **reading DTCs and measured values stays open**. [2+: wiki.vcdspro.de,
  vag-coding.net]. SFD1 arrives ~2020 on MQB-evo/MEB; SFD2 lists the Ibiza KJ1 from 02/2024. A 2017-2020
  Ibiza 6F is listed nowhere with SFD (absence of a listing: **unverified**). Either way it does not
  affect read-only use.

### 1.3 What the ELM327 needs (today's connector does not do it)

| Need | Command | Source |
|---|---|---|
| Request header | `AT SH 714` | ELM327 datasheet [confirmed] |
| Receive filter to the unit's response ID (otherwise the adapter's default 7E8 filter can drop 77E) | `AT CRA 77E` (no argument / `AT AR` restores) | datasheet p.16-17 [confirmed] |
| Multi-frame answers (ISO-TP): the Flow Control must go to the **request ID** (714). The datasheet does not state the default FC ID for mode 0; ISO-TP defines FC as the reply to the sender | `AT FC SH 714`, `AT FC SD 30 00 00`, `AT FC SM 1` (datasheet p.61 uses the same pattern for a 7B0 example) | datasheet p.17, p.60-61; Wikipedia ISO 15765-2. Default-FC behaviour **unverified** |
| Back to the engine | `AT SH 7E0`, `AT CRA 7E8` (or `AT AR`), `AT FC SM 0` | datasheet |

- Single-frame answers (≤ 7 bytes: most 0x22 measured values) need only `SH` + `CRA`. Multi-frame
  ones (identification strings F187/F189, `19 02` lists with more than one DTC, mode 09 CALID) need the
  FC setup.
- Clone support: a community reference says some "v2.1" clones lack `ATCF`/`ATCM` and uses
  `ATCRA 7E8` as a good-clone test [1]. Nothing found for the Vgate iCar Pro: the app must **probe**
  `AT CRA` and `AT FC SH` at connect time (reply `OK` vs `?`) and degrade to "single-frame only" or to
  "7Ex only". **(unverified on our adapter)**
- OBDb flags many non-engine entries with `fcm1: true` — probably "use flow-control mode 1", consistent
  with the above **(unverified, meaning not documented)**.
- The app today: `core/constants/ecu_names.ts` only knows 7E0..7E7 and computes the response as +8;
  `Elm327DeviceConnector.send(data, target)` picks the `target + 8` response and does not set CRA/FC.
  `CodeRef.ecu` (`DID:xxxx@ECU`) already carries a target per code (SPEC 0057).

## 2. DIDs worth reading, per unit

All are `22 <DID>` (ReadDataByIdentifier, read-only). Formulas from the OBDb signalsets
(len = bits, bix = bit index). "Years" = years with a test capture in OBDb/Seat-Ibiza (6F = 2018+).

### 2.1 Instrument cluster 714 / 77E

| DID | Value | Formula | Evidence |
|---|---|---|---|
| 2203 | Odometer | 24-bit, km | [cap 6F] 2023/2024/2025; also Seat-Leon (MQB) 2015-2023 |
| 202F | Engine oil temperature | A − 58 °C | [cap 6F] 2023-2025; Leon |
| 1014 | Outside (ambient) temperature | A/2 − 50 °C | [cap 6F] 2023-2025; Arona 2019, Polo 2018/2022 |
| 224B | Oil thermal wear (km-equivalent) | 16-bit, km | [cap 6F] 2023; Arona 2019, Polo |
| 2211 | Charge air pressure (gauge %) | A·100/255 % | [cap 6F] 2023 |
| 2206 | Fuel level | A, L | [cap 6J] 2009/2013; Polo AW 2018 [1 MQB-A0 capture] |
| 229A | Fuel remaining | 16-bit /8, L | [cap 6J] only |
| 2294 | Range | 16-bit, km | [cap 6J] 2009 only; A1 2015 |
| 2299 | Average fuel (OBDb `FUEL_AVG`; unit given as L, meaning unclear) | 16-bit /10 | [cap 6J]; Polo AW 2018 |
| 22B0 | Fuel volume | bix336 16-bit /10, L | [no cap] |
| 22B8 | Odometer high-res | 32-bit /1000, km | [no cap] Polo/T-Cross/A1/Leon, not in Ibiza set |

Fuel litres on the cluster: **2206 has one MQB-A0 capture (Polo AW 2018)**, so it is the best
candidate; 229A/2294 are 6J-era and may not exist on the 6F. The engine already gives litres via
14B4 (answered on our car). The dash gauge vs 0x2F question from the previous note can be closed by
reading 2206 and 14B4 together. Range: no 6F-verified DID.

### 2.2 Gateway 710 / 77A (battery monitor J367 data)

| DID | Value | Formula | Evidence |
|---|---|---|---|
| 2A0A | 12 V battery temperature | A − 40 °C | [cap 6F] 2023 (also Leon 2023) |
| 2A07 | Battery voltage | 16-bit /1000 + 4, V | [no cap] |
| 2A09 | Battery current | signed 32-bit /1000, A | [no cap] |
| 2A0C | Battery state of charge | A, % | [no cap] |
| 2A10 | Rest voltage | A/10 + 9, V | [no cap] |
| 2A0F | Usable charge | A, Ah | [no cap] |
| 2A00 | Start/stop target voltage | A/10 + 10.6, V | [no cap] |

Volkswagen-Polo's signalset reads 2A0A as an odometer; the 6F and Leon captures contradict it: keep
the temperature meaning. Only present on cars with the battery monitoring sensor (start/stop):
**fit on our car unverified**.

### 2.3 HVAC (Climatronic) 746 / 7B0 — where the A/C data lives

Our old DIDs 0093/0001/0002 (from the original ODX-based design, `vag_did_catalog.json`, odxIds
IDE00193/IDE00201/IDE00202) appear in **no** OBDb VAG signalset on any header; the engine rejects them
with 0x31. Their real home is most likely the HVAC unit (they are A/C quantities) but with different
DID numbers on MQB **(unverified)**. OBDb's MQB HVAC DIDs (all **[no cap]**, but the same DID+formula
appears in Ibiza, Arona, T-Cross, Leon and Golf sets [2+ definitions]):

| DID | Value | Formula |
|---|---|---|
| 2609 | Outside temperature | A/2 − 50 °C |
| 2613 | Cabin temperature | signed 16-bit /10, °C |
| 2605 | Refrigerant (high side) pressure | A/5, bar |
| 2603 | Compressor speed | A·100, rpm |
| 2604 | Compressor load | A/10, Nm |
| 27D6 | Compressor power | bix16 8-bit /25, kW |
| 482B | A/C clutch | A (state) |
| 2612 | Temperature after evaporator | signed A·0.333, °C |
| 260C / 260D | Left / right vent temperature | A·0.333, °C |
| 2606 / 2607 | Radiator fan duty actual / commanded | A·0.4, % |
| 2622 / 2626 | Left / right temperature flap | bix16 A/2, % |
| 261E / 261F | Recirculation flap actual / target | 16-bit raw |

Note: a manual-A/C 6F (not Climatronic) may have a simpler HVAC unit or none at 746 **(unverified)**.

### 2.4 ABS/ESP 713 / 77D, steering 712 / 77C

| Hdr | DID | Value | Formula | Evidence |
|---|---|---|---|---|
| 713 | 1800-1803 | Wheel speeds FL/FR/RL/RR | 16-bit /10, km/h | [no cap]; defined in 6 MQB sets (Golf: /100) |
| 713 | 1816 | Brake pressure | bix8 signed 16-bit /100, bar | [no cap] |
| 713 | 1821 | TPMS (indirect) status: available flag, odometer at last adaptation/warning, per-tyre diffusion and flat indicators | bit fields | [no cap] — **not pressures** |
| 712 | 1812 | Steering wheel angle | 16-bit /8 − 750, deg | [no cap] |
| 712 | 1805/1806 | Steering torque 1/2 | signed 16-bit ·0.004395 + 0.06 | [no cap] |

Tyre pressure: the 6F uses indirect TPMS (wheel-speed based) in the OBDb set; only the Polo set has
pressure DIDs (70B `18A0..18A3`, [no cap]) for direct TPMS. Expect **no tyre pressures** on our car.

### 2.5 Airbag 715 / 77F

Crash counters 2353-2357 (front, driver, passenger, rear, rollover): [cap 6F] 2023. Read-only and
useful for a used-car check (SPEC 0048) — "0 crashes recorded".

### 2.6 Engine 7E0 additions (not yet in our catalog)

| DID | Value | Formula | Evidence |
|---|---|---|---|
| 11BA | Oil level | 16-bit /2500, cm | [cap 6F] 2023 |
| 11BB | Oil level, critical threshold | 16-bit /2500, cm | [cap 6F] 2023 |
| 15A4 | Oil level, static | 16-bit /250, mm | [cap 6F] 2023 |
| 15B9 | Oil level, dynamic average | 16-bit /250, mm | [cap 6F] 2023 |
| 113F | Fuel rate | 16-bit /100, L/h | [cap 6F] 2023 |
| 1160 | Odometer high-res | 32-bit /1000, km | [cap 6F] 2023 |
| 295A / 295B | Vehicle / control-module mileage | — | [1] VW_Flash constants (Simos18), formula unknown |
| F442 | Control module voltage (UDS mirror of 01 42) | — | [1] VW_Flash |

Oil level only exists with an oil level sensor (G266), common on TSI engines; **unverified on ours**.

### 2.7 What a passenger cares about — summary

| Wish | Best source | Status |
|---|---|---|
| Fuel litres | 7E0 14B4 (answers on our car); 714 2206 | 14B4 works; 2206 to probe |
| Range | 714 2294 | 6J-only capture: probe, do not trust |
| Odometer | 714 2203; 7E0 10E0 (answers) | good |
| Oil temperature | 7E0 11BD (answers); 714 202F | good |
| Oil level | 7E0 11BA / 15A4 | probe |
| Battery SoC / temp | 710 2A0C / 2A0A | probe (needs battery sensor) |
| Outside / cabin temp | 714 1014; 746 2609 / 2613 | 1014 captured on 6F |
| Wheel speeds | 713 1800-1803 | probe |
| Tyre pressure | — | not available (indirect TPMS) |
| Service interval (days/km) | none found as a readable DID; VCDS shows it as cluster adaptation channels | out of reach without a capture (see 3.4) |
| Gear | 7E0 14CB (answers) | good |
| A/C data | 746 2605/2603/2612/482B | probe |

## 3. Other UDS services (read-only) and what stays out

### 3.1 Read-only services usable

| SID | Service | Use |
|---|---|---|
| 0x22 | ReadDataByIdentifier | measured values, identification |
| 0x19 | ReadDTCInformation | fault memory **per unit** (not only the emissions DTCs of modes 03/07) |
| 0x10 01 / 10 03 | Default / extended session | already used (SPEC 0057) |
| 0x3E | TesterPresent | presence probe, keep-alive |

### 3.2 ReadDTCInformation (0x19)

| Request | Answer |
|---|---|
| `19 01 <mask>` | count of DTCs matching the status mask |
| `19 02 <mask>` (e.g. mask `AF`/`FF`) | availability mask, then 3-byte DTC + 1 status byte each |
| `19 04 <DTC3> <rec>` (rec `FF` = all) | snapshot (freeze frame): record no., DID count, DID + data |
| `19 06 <DTC3> <rec>` | extended data: on VAG, priority, frequency counter, mileage/date (layout **unverified**) |
| `19 0A` | all supported DTCs |

Source: ISO 14229 summary at uds.readthedocs.io; MQB-sniffer capture `19 02 AE` → `59 02` on a Golf 7
cluster. A 3-byte UDS DTC = 2-byte code + failure-type byte (OBD-on-UDS); for P/C/B/U codes the first
two bytes encode the SAE code exactly as in mode 03 (our `parseDtcResponses` logic) **(inferred)**.
VAG's own 5-digit fault numbers are lookup tables, not a formula; we show the SAE form plus the unit
name. Status bits (testFailed, confirmed, pending, warning-indicator requested...) are standard ISO
14229 **(not sourced here; take from the standard when implementing)**.

### 3.3 Identification DIDs (safe, per unit)

From bri3d/VW_Flash `lib/constants.py` (MQB engine context) and opendbc's FW query (reads F187 on
engine, gearbox, SRS, EPS, radar, camera):

| DID | Meaning |
|---|---|
| F187 | VW spare part number (e.g. "04C906...") |
| F189 | Software version |
| F191 / F1A3 | Hardware number / version |
| F197 | System name (e.g. "J533 Gateway") |
| F19E / F1A2 | ASAM/ODX file id / version (names the unit's data description) |
| F1AD | Engine code letters |
| F18C | Serial number (identifying: never log, like VIN) |
| F17C | FAZIT id (identifying: never log) |
| 0600 | Coding value (a read of the coding: read-only, display only) |

F18C/F190 are already treated as identifying by `trace_anonymizer.ts`; F17C must join them.

### 3.4 Out of scope — never implemented (risk of bricking or of changing the car)

| Service | Why |
|---|---|
| 0x14 ClearDiagnosticInformation | erases fault memory (write). Mode 04 is already forbidden |
| 0x2E WriteDataByIdentifier, 0x3D WriteMemoryByAddress | writes / coding / adaptation (service-interval reset lives here) |
| 0x27 SecurityAccess | unlocks writes; repeated failures lock the unit out |
| 0x31 RoutineControl | runs actions (basic settings, DPF regen, tests) — even "read" routines are excluded |
| 0x2F InputOutputControl | output tests (moves actuators) |
| 0x10 02 programming session, 0x34-0x37 transfer, 0x11 ECUReset | flashing / reset |
| 0x28 CommunicationControl, 0x85 ControlDTCSetting | disable bus traffic / DTC logging |
| 0x23 ReadMemoryByAddress | read-only in theory, but VAG answers `7F 23 33` (needs security) and addresses are undocumented |

## 4. OBD modes 06 and 09

### 4.1 Mode 09 (vehicle information, broadcast 7DF)

| InfoType | Meaning | Format |
|---|---|---|
| 00 | supported bitmap | 4 bytes |
| 02 | VIN | 17 ASCII, multi-frame (already used) |
| 04 | Calibration ID (CALID) | 16 ASCII per id, multi-frame |
| 06 | Calibration verification number (CVN) | 4 bytes per CALID |
| 08 | In-use performance tracking (spark) | 2-byte counters: OBD condition, ignition cycles, catalyst/O2/EVAP/EGR... num/den pairs |
| 0A | ECU name | 20 ASCII ("ECM-EngineControl") |

Sources: Wikipedia OBD-II PIDs (Service 09), python-OBD commands/decoders (00-06 only). Which ones
our car supports: **unverified** — ask `09 00` first. CVN/CALID tell whether the engine software is
stock (useful in the used-car check, SPEC 0048); IPT ratios show how often each monitor completes.

### 4.2 Mode 06 (on-board monitor test results, broadcast 7DF)

- `06 00` (then 20, 40, ... E0) → supported MID bitmap; `06 <MID>` → one or more 9-byte blocks:
  MID, TID, Unit-and-Scaling ID, value (2), min (2), max (2). Pass = min ≤ value ≤ max.
- MIDs: 01-10 O2 sensors, 21-24 catalyst, 31-34 EGR, 35-38 VVT, 39-3D EVAP/purge, 41-50 O2 heaters,
  81-84 fuel system, 85-86 boost, A1 misfire general, **A2-A4 misfire cylinders 1-3** (our 1.0 is a
  3-cylinder; **unverified**), B0-B1 particulate filter.
- Unit-and-Scaling table: python-OBD `UnitsAndScaling.py` (0x01-0x41 unsigned, 0x81+ signed), from
  SAE J1979 / ISO 15031-5. TID names are manufacturer-defined for most MIDs.
- VAG/EA211 support of mode 06: **no public evidence found**. Ross-Tech reads misfire counters via
  measuring blocks (manufacturer-specific), not mode 06. Probe `06 00` on the car.

### 4.3 Mode 0A (permanent DTCs)

Added for US/California inspection; optional in the standard. EU cars (Ford, Peugeot) answer NRC 0x11
(AndrOBD issue #257) [1, non-VAG]. Treat as probably unsupported; `0A` is already in
`READ_ONLY_MODES`, just handle 0x11 silently.

## 5. Recommended order (SPEC drafts in `specs/backlog/`)

1. **SPEC 0061 — Gateway-routed units: address map, ELM327 per-unit addressing, presence and
   identification.** Prerequisite for everything else. Adds the +0x6A map, CRA/FC handling with a
   connect-time capability probe, `3E 00` presence on the known units, and an identification card per
   unit (F187/F189/F191/F197 + mode 09 CALID/CVN/ECU name).
2. **SPEC 0062 — Non-engine DID catalog and telemetry** (cluster, gateway battery, HVAC, ABS, airbag,
   engine oil level). Lifts the "non-engine codes are never identified nor polled" invariant for the
   curated units only.
3. **SPEC 0063 — Fault memory per unit (UDS 0x19) and monitor test results (mode 06).**

First real-car step for all three (one manual session, before or with 0061 AC): `AT CRA`/`AT FC SH`
replies; `3E 00` on 710/713/714/715/746/712/70E; `22 2203`, `22 1014`, `22 2206` on 714; `22 2A0A` on
710; `22 2609` on 746; `09 00`; `06 00`; `19 02 FF` on 7E0 and 714.

## 6. Licensing

OBDb signalsets are CC BY-SA 4.0 ("see https://github.com/OBDb for how to credit it"). The repo is
public, so any value copied into our catalogs keeps attribution in the JSON (as
`obdb_did_catalog.json` already does) and that data stays under the same licence. OBDb's README asks
product makers to write to them before launching; DeepDeepCar is personal use, not a product, so this
step does not apply (project decision), attribution does.

## Sources

- OBDb Seat-Ibiza signalset and tests: https://github.com/OBDb/Seat-Ibiza (raw: https://raw.githubusercontent.com/OBDb/Seat-Ibiza/main/signalsets/v3/default.json; e.g. https://raw.githubusercontent.com/OBDb/Seat-Ibiza/main/tests/test_cases/2023/commands/714.77E.222203.yaml, https://raw.githubusercontent.com/OBDb/Seat-Ibiza/main/tests/test_cases/2023/commands/710.77A.222A0A.yaml; generations: https://raw.githubusercontent.com/OBDb/Seat-Ibiza/main/generations.yaml)
- OBDb siblings: https://github.com/OBDb/Seat-Arona, https://github.com/OBDb/Volkswagen-Polo, https://github.com/OBDb/Volkswagen-T-Cross, https://github.com/OBDb/Audi-A1, https://github.com/OBDb/Seat-Leon, https://github.com/OBDb/Volkswagen-Golf (Skoda-Scala/Kamiq/Fabia: empty signalsets)
- OBDb SAE J1979: https://github.com/OBDb/SAEJ1979
- VAG UDS CAN IDs from ODIS: https://github.com/ConnorHowell/vag-uds-ids
- openpilot issue #1238 (MQB F189 scan, +0x6A rule): https://github.com/commaai/openpilot/issues/1238
- opendbc Volkswagen FW query: https://github.com/commaai/opendbc/blob/master/opendbc/car/volkswagen/values.py
- MQB-sniffer (ELM327 captures, Golf 7): https://github.com/mrfixpl/MQB-sniffer
- mqb_contitool: https://github.com/perkthefox/mqb_contitool (issues #106, #159, #247)
- VW_Flash constants: https://github.com/bri3d/VW_Flash/blob/master/lib/constants.py
- ELM327 datasheet: https://www.elmelectronics.com/wp-content/uploads/2016/07//ELM327DS.pdf
- ELM327 clone notes (community): https://github.com/TheTom/elm327_obd_for_mac/blob/main/ELM327_TECHNICAL_REFERENCE.md
- ISO 15765-2: https://en.wikipedia.org/wiki/ISO_15765-2 · UDS: https://en.wikipedia.org/wiki/Unified_Diagnostic_Services · https://uds.readthedocs.io/en/latest/pages/knowledge_base/service.html
- OBD-II PIDs (modes 06/09/0A): https://en.wikipedia.org/wiki/OBD-II_PIDs
- python-OBD: https://github.com/brendan-w/python-OBD (obd/commands.py, obd/decoders.py, obd/UnitsAndScaling.py)
- AndrOBD issue #257 (mode 0A on EU cars): https://github.com/fr3ts0n/AndrOBD/issues/257
- SFD: https://wiki.vcdspro.de/informationen/sfd-schutz-der-fahrzeugdiagnose-r32/ , https://www.vag-coding.net/tutorials-information/vcds-what-is-sfd-protection/
- Ross-Tech misfire diagnosis (measuring blocks, not mode 06): https://wiki.ross-tech.com/wiki/index.php/Misfire_Diagnosis
- Service interval as cluster adaptation (write, out of scope): https://www.carscanner.info/coding-mqb/ , https://carport-obd.com/en/wiki/mqb-service (channel numbers not confirmed)
- VCDS log sample showing fault priority/frequency: https://vagcode.info/en/brands/volkswagen/passat/362/log-416.html
