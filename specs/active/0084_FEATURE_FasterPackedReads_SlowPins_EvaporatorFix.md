# SPEC 0084 — Packed reads that survive one bad reply, slow pins, evaporator temperature

Status: active 2026-12-23 · Estimated effort: S (half a day) · Depends on: 0062 (unit catalog, poll plan), 0070 (packing), 0082 (critical signals)

## Objective

Block 1 of the improvement plan drawn up after studying the open source project Caruspex (MIT, https://github.com/SenseiIssei/Caruspex). Ideas only; no code was copied. The four trips of 2026-12-20 and 2026-12-23 show three faults:

1. **`multiPid` was off in all four.** The probe asked `01 00 0C`, mixing the range marker 00 with a data PID. Caruspex never packs a range marker. That this is why the car failed the probe is a hypothesis: the raw answer was not in the trip file.
2. **One bad reply turned packing off for the whole connection.** `multiDid` was on in one trip and off in three.
3. **Pinned sensors took a third of the reads.** Coolant and voltage were asked every second, like rpm.

The temperature after the evaporator (746 2612) was also wrong: the OBDb formula reads only the first of its two bytes, so it always showed under 1 °C.

## Requirements

- **RF1 — Probe** (`infrastructure/link_tuning.ts:probeLinkTuning`): two data PIDs, never a range marker. A lever that is off keeps the reason (`multiPidNote`, `multiDidNote`: raw answer, error or NRC), exported in the trip's `scheduler.link`.
- **RF2 — Filler bytes** (`infrastructure/multi_read_codec.ts`): a tail of one repeated 00/55/AA/CC, at most 7 bytes and after at least one code, is ignored.
- **RF3 — Shrinking groups** (`services/sensor_reader.ts:strike`, `packLimit`): two untrusted replies in a row to a code halve its group (6, 3, 2, 1), so the culprit ends up alone. A code left out twice in a row is read alone. Eight untrusted replies in a row turn the lever off. Before any packed reply has worked, one with only the first code, or NRC 0x13 to a packed DID request, still turns it off at once.
- **RF4 — Slow pins** (`lib/poll_plan.ts:livePollInterval`): temperatures, supply voltage, fuel level and odometers of the engine every 5 s in `useLiveReadings`. The explorer keeps its rate; alerts and the health check have their own reads.
- **RF5 — Evaporator**: 746 2612 = raw16 / 10 - 40 °C. Own deduction, not OBDb's formula.

## Acceptance criteria

- [x] **AC1** Probe: an ECU that refuses 00 next to a data PID gets multi-PID; a rejected probe keeps its raw answer.
- [x] **AC2** Filler tails accepted; mixed, over-long and code-less tails rejected; a filler byte that is a code still expected is read as that code.
- [x] **AC3** A code that garbles its group ends alone with the rest packed; one bad reply among good ones changes nothing; a link that never packs ends without packing.
- [x] **AC4** Pinned coolant and voltage every 5 s, rpm every second, unit codes every 2 s.
- [x] **AC5** 2612 decodes OBDb's 2023 capture (`024E`) to 19 °C.
- [ ] **AC6 — manual user verification:** a real trip shows `scheduler.link.multiPid: true`, or a `multiPidNote` that says why not.
- [ ] **AC7 — manual user verification:** with the air conditioning on, the evaporator temperature falls to a few degrees above zero; with it off, it rises towards the outside temperature.

## Out of scope

- `ATAT2`, `ATST` and STN batching: decide after AC6.
- The doubtful cabin temperature (746 2613).
