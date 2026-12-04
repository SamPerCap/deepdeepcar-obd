# Sensor sources and catalog cross-check (2026-12-04)

Research note. Inputs: the two real-car bundles of 2026-12-02/03 (Seat Ibiza 6F, sessions 1-5),
the bundled catalogs (`obd_standard_catalog.json`, `vag_did_catalog.json`) and the open sources
listed at the end. Nothing here is implemented yet.

## 1. The two values that "do not fit"

### Throttle "Posición del acelerador" ~14 % without touching the pedal

Raw data from our car (mode 01):

| PID | Condition | Raw | Value |
|---|---|---|---|
| 0x11 | ignition on, engine off | 0x2D | 17.6 % |
| 0x11 | idle, ~955 rpm | 0x23-0x26 | 13.7-14.9 % |

The decoding is correct (A*100/255, identical in Wikipedia, python-OBD, CSS Electronics and
OBDb SAEJ1979). The value is real and normal: 0x11 is the **absolute** throttle-plate signal as a
fraction of the sensor reference, not "how much you press". OBDb's capture of a 2023 Ibiza 6F
shows the same floor on the **pedal** sensors at rest: 0x49 = 0x24 (14.1 %), 0x4A = 0x23 (13.7 %);
pressed: 72.9 % / 76.1 %.

Problems on our side:
- **Naming.** 0x11, 0x45, 0x47, 0x48 are called "Posición del acelerador ..." — in everyday Spanish
  "acelerador" is the pedal. They are the throttle plate ("mariposa").
- **0x49 (pedal D) is missing from the catalog** although the car advertises it (only 0x4A is there).
  0x5A (relative pedal) is not supported by this car.
- The "typical" text of 0x45 says "near 0 % without pressing"; not checked on this car (0x45 was
  never polled in the bundles).

Fix options: rename to "Apertura de la mariposa", add 0x49 and 0x4C, and offer a derived
"Pedal pisado %" = (D - D_rest) / (D_full - D_rest) with D_rest learned per car (rest ~14 %,
full ~73-80 % per the OBDb capture). Pedal voltages also exist as UDS DIDs on 7E0: 0x102A / 0x102B
(mV, raw/5), confirmed on the 2023 capture.

### Fuel level 55 % with the tank "almost full"

Raw data: 0x2F answered 0x8C (54.9 %) in all 9 reads on 2026-12-03 15:53 (idle). Decoding is
correct. So the engine ECU itself reported 55 %; this is not an app bug.

What we cannot tell yet is whether 55 % is right. Facts gathered:
- The 6F tank is 40 L (OBDb 2023 capture: `22 24FC` and `22 14B4` max out at 40 L).
- On the 2023 capture the UDS mirror of 0x2F (`22 F42F`) reached 0xF0 = 94 %, so the PID does
  reach high values on this platform.
- On MQB the gateway forwards the raw sender resistance to the engine ECU
  (`OBD_Tankgeber_01`, opendbc `vw_mqb.dbc`), while the cluster computes its own displayed
  content (`KBI_Tankinhalt_hochaufl`, "displayed tank content, high resolution"). Dash gauge and
  0x2F are therefore different computations and can disagree (inference, not confirmed).
- NHTSA bulletins exist for VW gauges not showing full after refuelling (other models).

Next check (needs the car): read in the same session `01 2F`, `7E0 22 24FC` (L, raw/10),
`7E0 22 14B4` (L, raw/100) and, on the cluster, `714 22 2206` / `22 229A`, and note what the dash
shows. If litres say ~22 L the ECU is consistent and the gauge is what is optimistic.

## 2. Catalog cross-check against SAE J1979 (OBDb SAEJ1979 signalset)

All 69 PIDs: scaling identical. Differences are unit choices only (O2 voltage in mV vs V,
0x32 in Pa vs kPa). Presentation gaps:
- Bit-field PIDs (0x12, 0x13, 0x1D, 0x1E, 0x41, 0x4F) are shown as one raw number ("flag 0-255");
  SAE defines them bit by bit (O2 sensors present, monitor ready/complete...).
- 0x14-0x1B carry a second signal (short-term trim per sensor, byte B) we ignore.
- 0x24-0x2B carry O2 voltage in bytes C-D we ignore.

Supported by this car (bitmaps 0100/0120/0140/0160) but **not in the catalog**:
0x01 (MIL + readiness), 0x03 (fuel system status), 0x30 (warm-ups since clear), 0x49 (pedal D),
0x4C (commanded throttle), 0x56 (long-term secondary O2 trim), 0x70 (boost A/B, multi-field).

## 3. New sensors available (OBDb `Seat-Ibiza`, captured on a 2023 Ibiza 6F)

Our discovery only probes DIDs 0x0000-0x00FF on 7E0 (`config/discovery_options.ts`), so none of
these has ever been tried. All on 7E0/7E8 unless stated; scaling from OBDb, test response verified.

| DID | Signal | Scaling |
|---|---|---|
| 22 24FC | Fuel in tank | raw16/10 L |
| 22 14B4 | Fuel level input | raw16/100 L |
| 22 F42F | Fuel level % (mirror of 01 2F) | A*100/255 |
| 22 F449 / F44A | Accelerator pedal D / E | A*100/255 |
| 22 102A / 102B | Pedal sensor 1 / 2 voltage | raw16/5 mV |
| 22 11BD | Engine oil temperature | raw16/10 - 273.1 °C |
| 22 11F0 | Actual boost (absolute) | raw16/128 kPa |
| 22 14CB | Engaged gear | A (255 = n/a) |
| 22 10E0 / 1160 | Odometer | km / raw32/1000 km |
| 22 1010 | Engine torque | signed raw16/10 Nm |
| 22 1097 | Alternator power | raw16*9.4247 W |
| 714 22 202F | Oil temperature (cluster) | A - 58 °C |
| 714 22 2203 | Odometer (cluster) | raw24 km |
| 714 22 1014 | Ambient temperature | A/2 - 50 °C |
| 710 22 2A07 / 2A0C | Battery voltage / state of charge | raw16/1000+4 V / % |
| 746 22 2609 / 2613 | Outside / cabin temperature | A/2-50 / raw16/10 °C |
| 713 22 1800-1803 | Wheel speeds | raw16/10 km/h |

Cluster fuel DIDs (`714 22 2206`, `22 229A`, `22 2294` range) are in the signalset but have no
2017+ capture: try them, do not trust them yet. Reaching 710/713/714/746 needs `ATSH` + `ATCRA`
to the matching response IDs; today the app (SPEC 0057) only addresses 7E0-7E7 with response = request + 8.

## 4. Licensing

OBDb data is CC BY-SA 4.0 (share-alike applies if their values are bundled into our catalog,
which must then carry attribution and the same licence for that data). Their README asks product
makers to contact them (support@clutch.engineering) before shipping. Decide before importing.

## Sources

- OBDb Seat-Ibiza signalset and 2023 test cases: https://github.com/OBDb/Seat-Ibiza
- OBDb SAE J1979 signalset: https://github.com/OBDb/SAEJ1979
- commaai opendbc, VW MQB DBC: https://github.com/commaai/opendbc/blob/master/opendbc/dbc/vw_mqb.dbc
- python-OBD commands/decoders: https://github.com/brendan-w/python-OBD
- OBD-II PIDs: https://en.wikipedia.org/wiki/OBD-II_PIDs
- CSS Electronics PID table: https://www.csselectronics.com/pages/obd2-pid-table-on-board-diagnostics-j1979
- NHTSA VW gauge bulletins (other models): https://static.nhtsa.gov/odi/tsbs/2020/MC-10174576-0001.pdf
