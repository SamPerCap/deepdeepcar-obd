# Reading as much as possible from every control unit (2026-12-06)

Research note, no code. Car: Seat Ibiza 6F (MQB-A0), 1.0 TSI 3-cylinder, manual gearbox, indirect TPMS,
Vgate iCar Pro BLE. Follows `2026-12-04_sensor_sources.md` and `2026-12-05_ecu_functions.md`; SPECs
0061 (gateway units, identification), 0062 (non-engine DIDs) and 0063 (UDS 0x19, mode 06) already
cover part of this. The per-item inventory with statuses lives in `docs/COVERAGE.md`; this note is the
evidence behind it. Read-only throughout: §8 lists what stays out for good.

## 0. Evidence levels and method

Every item carries one of:

| Level | Meaning |
|---|---|
| **our car** | Answered (or rejected) on our Ibiza in a real bundle (2026-12-02..04, local, not committed). |
| **6F capture** | OBDb `Seat-Ibiza` `command_support.yaml` lists it as supported for a 6F model year (2018+). |
| **sibling capture** | Supported in a capture of an MQB/MQB-A0 sibling (Polo AW 2018+, Arona, T-Cross, A1 GB 2019+, Leon 5F 2013+). |
| **6J only** | Only captured on the previous Ibiza generation (2008-2017, PQ25 platform). |
| **defined only** | In an OBDb signalset or another source, never captured. |
| **inferred** | Reasoned from the above; no source states it. |

**New fact since the previous notes.** OBDb test folders carry a `command_support.yaml` per model year
with `supported_commands_by_ecu` **and** `unsupported_commands_by_ecu`. The 2023 Ibiza file is a full
capture of every unit, not just the engine. The earlier notes marked HVAC/ABS/battery DIDs as
"[no cap]" because they only looked at `commands/*.yaml` names; that was wrong. Counts below were
computed by a script over those files (OBDb repos fetched 2026-12-06), not by hand.

Counts per unit for the OBDb `Seat-Ibiza` signalset (DIDs defined / 6F capture / sibling only / 6J only /
defined only / rejected by a 6F):

| Unit | Defined | 6F capture | Sibling only | 6J only | Defined only | Rejected by a 6F |
|---|---|---|---|---|---|---|
| 7E0 engine | 452 | 131 | 156 | 37 | 128 | 321 |
| 7E1 gearbox (DSG, absent on ours) | 229 | 132 | 81 | 0 | 16 | 97 |
| 714 cluster | 11 | 5 | 2 | 2 | 2 | 6 |
| 710 gateway (battery) | 11 | 11 | 0 | 0 | 0 | 0 |
| 746 HVAC | 22 | 18 | 2 | 0 | 2 | 4 |
| 713 ABS/ESP | 13 | 11 | 2 | 0 | 0 | 2 |
| 712 power steering | 3 | 2 | 1 | 0 | 0 | 1 |
| 715 airbag | 5 | 5 | 0 | 0 | 0 | 0 |
| 70E central electrics | 1 | 1 | 0 | 0 | 0 | 0 |
| 74F front camera | 1 | 0 | 0 | 0 | 1 | 1 |

"Rejected by a 6F" on 7E0 is high because the signalset merges every engine (diesel, CNG, 1.5 TSI);
one 6F engine only answers its own subset. The 2023 capture is a different engine from ours (it
answers PIDs 34/67/68/6D, ours does not; it answers `24FC`, ours rejects it), so **6F capture means
"worth probing first", not "will answer"**.

Our car, from the bundle of 2026-12-04:

- Mode 01 bitmaps: `01 00` → `BE3EB813`, `01 20` → `A007A011`, `01 40` → `FED38401`, `01 60` → `00010000`.
  Decoded programmatically: **40 PIDs** (01 03 04 05 06 07 0B 0C 0D 0E 0F 11 13 14 15 1C 1F 21 23 2E 2F
  30 31 33 3C 41 42 43 44 45 46 47 49 4A 4C 4F 50 51 56 70). 37 are catalog entries; 01 and 03 are
  read by services (readiness, fuel cut); only 70 is not read at all.
- 7E0 DIDs answering: 1010 102A 102B 1097 10E0 11BD 11F0 14B4 14CB and **00FF** (11 bytes, meaning
  unknown, found by the 0000-00FF sweep). Rejected: 24FC, 0093, 0001, 0002 (NRC 0x31).
- The 0000-00FF sweep: 779 requests over several sessions, latency p50 112 ms, p90 143 ms, max 241 ms;
  770 × NRC 0x31, 6 × NRC 0x22, 3 positive (all 00FF).

## 1. Mode 01: PIDs 01, 03, 70 and the bit fields

All formulas from OBDb `SAEJ1979` (bit index `bix` counted from the MSB of byte A) and Wikipedia
"OBD-II PIDs", which agree. **[2+, defined; 01 and 03 answered on our car or advertised]**

### 1.1 PID 01 — monitor status since DTCs cleared (4 bytes, A-D)

| Bits | Meaning |
|---|---|
| A7 | MIL on |
| A6-A0 | number of emissions DTCs stored |
| B3 | 0 = spark ignition (our car), 1 = compression ignition: selects the meaning of C/D |
| B2 / B1 / B0 | components / fuel system / misfire monitor **supported** (1 = yes) |
| B6 / B5 / B4 | components / fuel system / misfire monitor **incomplete** (0 = ready) |
| C7..C0 (spark) | supported: EGR/VVT, O2 heater, O2 sensor, A/C refrigerant, secondary air, EVAP, heated catalyst, catalyst |
| D7..D0 (spark) | incomplete, same order as C (0 = ready) |

`core/value_objects/readiness.ts:decodeReadiness` already decodes this for pre-ITV; what is missing is
a sensor-style view (MIL, count, per-monitor rows).

### 1.2 PID 41 — monitor status this drive cycle

Byte A reserved; B-D like PID 01 but "enabled" (1 = enabled) and "completed" (0 = completed) for the
current cycle. Advertised by our car; shown today as one raw number.

### 1.3 PID 03 — fuel system status (2 bytes, one per fuel system)

Value per byte: 0 not running, 1 open loop (cold), 2 closed loop, 4 open loop by load or **decel fuel
cut**, 8 open loop by fault, 16 closed loop with a feedback fault. Byte B = system 2 (0 on a one-rail
engine, inferred). Read today by `trip_service.ts` for fuel-cut detection only.

### 1.4 PID 70 — boost pressure control (9 bytes)

| bix | Signal | Formula |
|---|---|---|
| 7 / 6 / 5 | A commanded / A actual / A control status supported | flags |
| 4 / 3 / 2 | same for B | flags |
| 8-23 | commanded boost A | raw16 / 32 kPa (absolute) |
| 24-39 | actual boost A | raw16 / 32 kPa |
| 40-55 / 56-71 | commanded / actual boost B | raw16 / 32 kPa |
| 78-79 / 76-77 | control status A / B | 1 open loop, 2 closed loop, 3 fault |

Only report signals whose "supported" bit is set. Compare with 7E0 `11F0` (actual boost, answers on
our car). **[2+ defined; advertised by our car; value never read]**

### 1.5 Other bit fields and multi-signal PIDs

| PID | Our car | Layout |
|---|---|---|
| 12 | not advertised | secondary air: bix5-7 = 1 upstream, 2 downstream, 4 atmosphere/off, 8 pump on for diagnosis |
| 13 | advertised, answers | O2 sensors present, 4 per bank: bit7 = B1S1 ... bit4 = B1S4, bit3 = B2S1 ... bit0 = B2S4 |
| 1D | not advertised | O2 present, 2 per bank, 4 banks (alternative to 13) |
| 1E | not advertised | bit0 = PTO active |
| 4F | advertised | A max equivalence ratio, B max O2 voltage (V), C max O2 current (mA), D max MAP (×10 kPa); the catalog decodes A only |
| 14-1B | 14, 15 advertised | A = O2 voltage (A/200 V); **B = short-term trim of that sensor ((B-128)·100/128 %), 0xFF = sensor not used in trim** |
| 24-2B | none advertised | A-B lambda (2/65536·raw), C-D voltage (8/65536·raw) |

Missing second signals on our car: **14#B, 15#B** (and 4F B-D). 24-2B and 34-3B are not advertised.

## 2. Engine DIDs (7E0)

### 2.1 Requested items

| DID | Value | Formula (OBDb) | Evidence |
|---|---|---|---|
| F42F | fuel level %, UDS mirror of 01 2F | A·100/255 | 6F capture 2023 |
| F449 / F44A | pedal D / E, mirrors of 01 49 / 4A | A·100/255 | 6F capture 2023 |
| F442 | control module voltage, mirror of 01 42 | raw16/1000 V | 6F capture 2023; VW_Flash names it |
| 1160 | odometer high resolution | raw32/1000 km | 6F capture 2023 |
| 11BB | oil level critical threshold | raw16/2500 cm | 6F capture 2023 |
| 15B9 | oil level dynamic average | raw16/250 mm | 6F capture 2023 |
| 295A | vehicle mileage | raw24 km | sibling capture (Arona 2019, Leon); **rejected by the 2023 6F**; VW_Flash: "Vehicle Mileage" |
| 295B | mileage with this ECU installed | raw24 m (OBDb) | sibling capture (Leon); rejected by the 2023 6F; VW_Flash: "Control Module Mileage" |

The F4xx block is a UDS mirror of mode 01: `22 F4 <pid>` returns the same bytes as `01 <pid>`.
Two sources agree: OBDb gives F40C/F40D/F42F/F442/F449 with exactly the J1979 formulas, and VW_Flash
names F40D "Vehicle Speed" and F442 "Control Module Voltage"; VW_Flash also uses F804 "Calibration ID"
and F806 "Calibration Verification Numbers", the mode 09 InfoTypes 04/06, so F8xx mirrors mode 09.
This is the ISO 27145 / WWH-OBD "legacy DID" mapping (ISO 27145-2 is paywalled: exact ranges
**inferred**). Use: a mirror reached by `22` goes through the per-unit session and can be read
alongside other DIDs without switching back to 7DF; it adds no new data.

### 2.2 What else the 6F engine exposes

131 engine DIDs answered on the 2023 6F. Groups that matter for a 3-cylinder TSI (all **6F capture**,
not probed on ours):

- Misfire: `1146` total, `1147-1149` per 1000 rev, `114F-1151` per cylinder (the 2023 engine reports
  cylinders 1, 3, 4: a 4-cylinder; ours will differ, **inferred**).
- Knock: `120E-1210` knock sensor per cylinder; `1715-1724` early-ignition counters.
- Cam timing: `136C/136E/1371/1373` actual/specified, `1125/1128` adaptation.
- Fuel: `159F` high fuel pressure actual, `11D7` commanded, `11CE` low pressure commanded, `128A`
  fuel temperature, `1139` mean injection quantity.
- Thermal: `1135` coolant at radiator outlet, `15B7` oil sump temperature, `1282` exhaust before
  catalyst, `F43C` exhaust temperature.
- Usage counters: `2998` manual engine starts, `2999` automatic (start/stop) starts.
- Oil service: `1230/1231` max/min oil level for the service interval.
- Accelerations `1633/1644` (longitudinal/lateral).

They are listed one by one in `docs/COVERAGE.md` with status "unknown": the sweep (SPEC 0065) tells
which answer on ours; a later SPEC catalogs the ones that do.

## 3. Mode 09 InfoTypes 08 and 0A

| InfoType | Content | Evidence |
|---|---|---|
| 08 | In-use performance tracking (spark): 1 count byte, then 2-byte counters in this order: OBD conditions encountered, ignition counter, catalyst B1 completions/conditions, catalyst B2, O2 B1, O2 B2, EGR, secondary air, EVAP, secondary O2 B1, secondary O2 B2 (num/den pairs: ratio = how often each monitor completes) | Wikipedia "OBD-II PIDs" Service 09; SAE J1979 [defined] |
| 0A | ECU name: 20 ASCII bytes, null padded (e.g. "ECM-EngineControl") | Wikipedia; already read by SPEC 0061 for the engine card |
| 0B | IPT for compression ignition | not applicable (petrol) |

Our car: `09 00` never sent; 0902 (VIN) answers. Whether 08 is supported: **unknown**; ask `09 00`.
A ratio below ~0.1 for a monitor means it rarely completes (catalyst/O2 monitors on short trips).

## 4. Units not covered by 0061-0063

| Unit | Request/response | What is readable | Evidence |
|---|---|---|---|
| 712 power steering | 712/77C | `1812` steering angle (raw16/8 − 750 °), `1805` torque sensor 1 (signed raw16·0.004395 + 0.06) answer; `1806` torque 2 rejected | 6F capture 2023 (fc=1) |
| 713 ABS (beyond 0062) | 713/77D | `1804` steering angle at ESP (signed, ·0.4375 °), `1816` brake pressure (signed raw16/100 bar), `180C` EDL active + brake temperatures (signed /2 °C), `180E` brake disc drying + odometer, `1810` hydraulic brake boost active, `1821` indirect TPMS status (adaptation/warning odometers, per-tyre diffusion and flat indicators), `18B6` counter-steer support | 6F capture 2023 |
| 70E central electrics (BCM) | 70E/778 | only `1945` washer nozzle heater active | 6F capture 2023; Arona, T-Cross |
| 70B TPMS (direct) | 70B/775 | `18A0-18A3` tyre pressures (A/40 bar) exist on the Polo set; **rejected by the 2023 6F**, consistent with indirect TPMS | OBDb Polo [defined]; Ibiza 2023 unsupported |
| 70A park assist | 70A/774 | no measured-value DID published | vag-uds-ids (address); OBDb none |
| 70C steering column electronics | 70C/776 | no measured-value DID published | vag-uds-ids |
| 773 infotainment | 773/7DD | `1814` SIM card in main unit (T-Roc only) | OBDb T-Roc [defined] |
| 767 telematics (eCall) | 767/7D1 | `0838` eCall battery, `2431` satellites visible/tracked; **rejected by the 2023 6F** | OBDb Polo/Leon/T-Roc |
| 74F front camera | 74F/7B9 | `F41B` distance to pedestrian: rejected by the 2023 6F | OBDb Ibiza |
| 70F all-wheel drive | 70F/779 | rejected by the 2023 6F (FWD car) | OBDb Ibiza 2023 unsupported |

For 70A, 70C and 773 the only read-only access known today is identification (F1xx, SPEC 0061) and
fault memory (`19 02`, SPEC 0063). Anything else needs the sweep (SPEC 0065).

Several entries the 2023 6F **rejected** are in SPEC 0062's list: 714 `2206`, `2294`, `229A`
(also `2299`, `22B0`, `2613` on 714), 746 `482B`. They may still answer on another cluster software;
keep them in 0062 as "probe" but do not expect them. 0062 entries the research note called "no capture"
are in fact **6F capture**: all of 710 (2A07/2A09/2A0C/2A10), 746 2603/2605/2609/2612/2613, 713 1800-1803.

## 5. Identification DIDs beyond F187/F189

From VW_Flash `lib/constants.py` (MQB engine/gearbox data records) and its fake-ECU test data:

| DID | Meaning | Note |
|---|---|---|
| F187 / F189 / F191 / F197 / F19E | part number, software version, hardware number, system name, ODX file id | in app (SPEC 0061) |
| F1A2 | ASAM/ODX file version | pairs with F19E |
| F1A3 | ECU hardware version | |
| F1AD | engine code letters (e.g. "DGUA" in the test data) | engine only |
| F1AA | VW workshop system name | |
| F1AB | logical software block version | |
| F17E | ECU production change number | |
| F1F4 | boot loader identification | |
| F15B | fingerprint and programming date | contains workshop codes: show date only |
| F1DF | ECU programming information | |
| 0405 | state of flash memory | |
| 0407 / 0408 | programming attempts / successful attempts | read-only counters, used-car interest |
| 0600 | **coding value** (long coding, raw bytes) | read-only display; never written back |
| F1A5 | coding repair-shop code (coding fingerprint) | workshop identifier: hex only, not logged |
| F186 | active diagnostic session | useful to confirm 10 03 took effect |
| F18C / F17C / F190 | serial number / FAZIT / VIN | identifying: never logged (F190 only via the VIN path) |

All `22` reads, single source [1: VW_Flash] for the meanings; F1xx are the ISO 14229-1 identification
range, VAG-specific names inferred from VW_Flash. Not probed on our car. Coding (0600) is the long
coding VCDS shows; its bit meanings are per part number (lookup tables, not public): show hex.

## 6. DID ranges per unit (for the exploratory sweep)

High bytes used in all fetched OBDb VAG signalsets (Ibiza, Arona, Polo, T-Cross, A1, Leon, Golf,
T-Roc, Octavia, A3), counted per header:

| Unit | Ranges seen (number of distinct DIDs) |
|---|---|
| 7E0 engine | 02xx 08xx(10) 10xx(104) 11xx(143) 12xx(42) 13xx(56) 14xx(43) 15xx(35) 16xx(28) 17xx(33) 18xx 19xx 1Axx(30) 1Bxx 20xx(72) 21xx 22xx 24xx-27xx 29xx(40) 2Axx-2Cxx 38xx-3Fxx 40xx-46xx 4Exx 4Fxx 51xx 52xx 58xx F4xx(18) FExx |
| 714 cluster | 05xx 10xx 20xx 22xx(11) 26xx |
| 710 gateway | 12xx 15xx 22xx 2Axx(27) 4Fxx 55xx |
| 746 HVAC | 08xx 26xx(20) 27xx 42xx 48xx 4Exx F4xx |
| 713 ABS | 03xx 18xx(13) 20xx 2Bxx(6) |
| 712 steering | 18xx |
| 715 airbag | 23xx |
| 70E BCM | 19xx |
| 70B TPMS | 18xx |
| 767 telematics | 08xx 24xx |
| 773 infotainment | 18xx |
| all units | F180-F1FF identification (ISO 14229-1), 0400-04FF and 0600-06FF (VW_Flash) |

Default sweep per unit = its rows above, at 0x100 granularity, plus F180-F1FF. Full 0000-FFFF on one
unit is 65,536 requests ≈ 2 h at our measured p50 of 112 ms: only on explicit request.

## 7. ELM327 notes for a sweep

- Each `22 xxxx` is one request/answer; negative answers are single frame (`7F 22 31`), positive ones
  may be multi-frame (needs the 0061 flow-control setup). Datasheet: `AT ST` sets the answer timeout in
  4 ms units (default 0x32 ≈ 200 ms); our measured max on 7E0 is 241 ms, so do not shorten it.
- NRC 0x78 (response pending) precedes the final answer in the same exchange; the codec already keeps
  only the final one.
- A run of NRC 0x22 (conditions not correct) or 0x7F (not in this session) on a range is worth one
  retry in 10 03 (SPEC 0057 rule); 0x33 (security) is final: never `27`.
- Rate: one request in flight (the mutex); a sweep runs at `live` priority or lower and yields to
  interactive reads. Busy NRC 0x21 = back off.

## 8. Out of scope, permanently (write, routine or risky)

`14` ClearDiagnosticInformation, mode 04, `2E` WriteDataByIdentifier (coding/adaptation, service
interval reset), `3D` WriteMemoryByAddress, `27` SecurityAccess, `31` RoutineControl (basic settings,
regenerations, even "read" routines), `2F` InputOutputControl (output tests), `10 02` programming
session, `34-37` transfers, `11` ECUReset, `28` CommunicationControl, `85` ControlDTCSetting, `23`
ReadMemoryByAddress (needs security on VAG), `2C` DynamicallyDefineDataIdentifier (writes a DID
definition into the ECU; VW_Flash uses it for logging: out). The sweep sends `22` and `3E` only.

## 9. Recommended next SPECs

1. **SPEC 0065 — exploratory DID sweep** per present unit (ranges of §6, raw storage, bundle export).
2. **SPEC 0066 — multi-signal and bit-field mode 01 + mode 09 08**: PID 70, PID 01/03/41 as sensor
   rows, second signals 14#B/15#B, 4F B-D, in-use performance ratios.
3. **SPEC 0067 — DID and identification catalog additions not in 0062**: engine F42F/F449/F44A/F442
   mirrors and 1160/11BB/15B9, the 710/713/712/746/714/70E DIDs captured on a 6F that 0062 does not
   list, identification extras of §5 on the unit card.
4. After the sweep has run on the car: catalog whatever answered (misfire/knock/cam groups of §2.2;
   295A/295B/028D, rejected by the 2023 6F, only if the sweep finds them).

## Licensing

OBDb data is CC BY-SA 4.0: every value copied into a bundled catalog keeps the attribution in the JSON.
VW_Flash's licence is not detected by GitHub (NOASSERTION): only DID numbers and names are cited
here as facts, no code or data files are copied.

## Sources

- OBDb signalsets and captures: https://github.com/OBDb/Seat-Ibiza (`signalsets/v3/default.json`, `tests/test_cases/<year>/command_support.yaml`, e.g. https://raw.githubusercontent.com/OBDb/Seat-Ibiza/main/tests/test_cases/2023/command_support.yaml), siblings https://github.com/OBDb/Seat-Arona, https://github.com/OBDb/Volkswagen-Polo, https://github.com/OBDb/Volkswagen-T-Cross, https://github.com/OBDb/Audi-A1, https://github.com/OBDb/Seat-Leon, https://github.com/OBDb/Volkswagen-T-Roc, https://github.com/OBDb/Audi-A3, https://github.com/OBDb/Skoda-Octavia, https://github.com/OBDb/Volkswagen-Golf, SAE J1979 https://github.com/OBDb/SAEJ1979
- VW_Flash data records: https://github.com/bri3d/VW_Flash/blob/master/lib/constants.py
- VAG UDS CAN IDs from ODIS: https://github.com/ConnorHowell/vag-uds-ids
- OBD-II PIDs (Service 01 PIDs 01/03/41/70, Service 09 08/0A): https://en.wikipedia.org/wiki/OBD-II_PIDs
- ISO 27145-2 (WWH-OBD data dictionary, legacy DID mapping; abstract only): https://standards.iteh.ai/catalog/standards/iso/16cfed3f-fea5-4b18-9193-e58f635fd493/iso-27145-2-2012
- UDS services: https://uds.readthedocs.io/en/latest/pages/knowledge_base/service.html
- ELM327 datasheet (AT ST, CRA, FC): https://www.elmelectronics.com/wp-content/uploads/2016/07//ELM327DS.pdf
- python-OBD (decoders): https://github.com/brendan-w/python-OBD
- opendbc VW FW query: https://github.com/commaai/opendbc/blob/master/opendbc/car/volkswagen/values.py
- VCDS "Advanced measuring values" on UDS units (no measuring blocks): https://www.seatcupra.net/forums/goto/post?id=3342607
