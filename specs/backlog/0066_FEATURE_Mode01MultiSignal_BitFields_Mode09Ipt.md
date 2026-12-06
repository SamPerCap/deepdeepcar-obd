# SPEC 0066 — Mode 01 multi-signal and bit-field PIDs (01, 03, 41, 70, 14/15 second trims, 4F) + mode 09 in-use performance

Status: backlog · Estimated effort: M (1-2 days) · Depends on: 0056 (catalog shape, Spanish names), 0058 («Sensores» detail), 0061 (mode 09 on the engine card) · Research: `docs/research/2026-12-06_max_coverage.md` §1, §3 · Siblings: 0065 (sweep), 0067 (DID catalog additions)

## Objective

Our car advertises 40 mode 01 PIDs. 37 are catalog sensors, but the bit-field ones (01, 13, 41) show as one meaningless number, 03 and 70 are not shown at all, and the second value of 14/15 (short-term trim per O2 sensor) and bytes B-D of 4F are ignored. Show every signal those PIDs carry, bit by bit where they are flags, and add the in-use performance ratios of mode 09 InfoType 08 (how often each emissions monitor completes). Read-only.

## Findings (sources in the research note)

1. Our car's bitmaps (`01 00/20/40/60` = `BE3EB813 A007A011 FED38401 00010000`) advertise 01, 03, 13, 14, 15, 41, 4F and 70 among the 40. PID 01 answers; `decodeReadiness` (`core/value_objects/readiness.ts`) decodes it for pre-ITV only; 03 is read by `trip_service.ts` for fuel cut only; 70 is never read.
2. Layouts (OBDb SAEJ1979 and Wikipedia agree): 01 = A7 MIL, A6-0 DTC count, B3 spark/compression, B0-2 supported / B4-6 incomplete, C/D per-monitor supported/incomplete (spark meaning, our car); 41 = same for this cycle (enabled/completed), byte A reserved; 03 = per byte 0/1/2/4/8/16 status enum; 70 = flags bix 2-7, four raw16/32 kPa pressures at bix 8/24/40/56, 2-bit statuses at bix 76/78; 14/15 B = (B−128)·100/128 %, 0xFF = not used; 4F = A ratio, B V, C mA, D ×10 kPa; 13 = O2 present, B1S1..B2S4 from bit 7.
3. Catalog decode (`infrastructure/sensor_catalog_schema.ts`) supports `BYTES_LINEAR` (from byte A only), `LINEAR` and `BITFIELD` (bit of byte A only); no byte offset, no enums, one value per PID.
4. Mode 09 InfoType 08: 1 count byte, then 2-byte counters: OBDCOND, IGNCNTR, then num/den pairs for catalyst B1/B2, O2 B1/B2, EGR, secondary air, EVAP, secondary O2 B1/B2 (Wikipedia, SAE J1979). Not known whether our car supports it (`09 00` never sent).

## Requirements

- **RF1 Signals per PID.** Catalog entries gain optional `signals: [{ id, name, nameEn, summary, unit, decode }]`; a PID with `signals` is read once per poll and yields one reading per signal. Ref grammar: `PID:70#A_ACT` (extend `parseRefString`/`formatRef`; existing refs unchanged). Decode gains `byteOffset` (default 0) for `BYTES_LINEAR`, `BITFIELD` gains `byteIndex` (default 0) and optional `invert` (for "0 = ready" bits), and a new `ENUM { byteOffset, bitOffset, bits, values: {n: Spanish label} }`. Zod validates all of it.
- **RF2 Entries.** `obd_standard_catalog.json`: PID 01 (signals: «Testigo de avería» MIL, «Averías guardadas» count, one «listo/pendiente» signal per supported spark monitor), 41 (same monitors, «habilitado/completado en este viaje»), 03 («Estado del sistema de combustible 1/2», enum), 70 («Presión de turbo ordenada/real A/B», status enum; a signal is only reported if its "supported" bit is set), 14 and 15 second signal («Corrección rápida de la sonda 1/2»; 0xFF → «No se usa»), 4F B-D, 13 bits («Sonda B1S1 presente» …). Each new PID gets its row in `obd_standard_catalog.sae_oracle.test.ts` (decode checked against the J1979 formula, computed programmatically, §14). Existing pins of `PID:13`, `PID:41`, `PID:4F` keep working (they show the first signal).
- **RF3 Readiness consistency.** `decodeReadiness` and the PID 01 signals share one bit table (single source, `core/constants/readiness_bits.ts`); pre-ITV verdicts unchanged (existing tests pass untouched).
- **RF4 Display.** «Sensores» detail of a multi-signal PID lists its signals (word + icon for flags, never colour only, U6); bit signals have no thresholds and show «Sí/No», «Listo/Pendiente». PID 70 detail shows «Real» next to 7E0 `11F0` when both are supported («Turbo (OBD): 182 kPa · Motor: 181 kPa»).
- **RF5 Mode 09 InfoType 08.** `application/services/ipt_service.ts:readInUsePerformance`: only when `09 00` advertises 08; parse count + pairs; ratio = num/den (den 0 → «sin datos»). Shown in «Salud del coche» → «Monitores de emisiones» as one row per monitor «Se completa en el 34 % de los viajes». 0B (diesel) ignored.
- **RF6 Simulator.** Default scenario answers 01 01, 01 03, 01 41, 01 70 (A only supported), 01 14/15 with B ≠ 0xFF, 01 4F, 09 00 with 08, 09 08 with known counters.

## Out of scope

- Compression-ignition meanings of 01/41 C-D (petrol car; the parser rejects B3 = 1 with «motor diésel: no soportado»).
- PIDs our car does not advertise (12, 1D, 1E, 24-2B, 34-3B): only their catalog oracle rows if added.
- Resetting monitors or counters (mode 04): forbidden.

## Acceptance criteria

- [ ] AC1 Schema: `byteOffset`, `BITFIELD.byteIndex/invert`, `ENUM`, `signals` validated; invalid shapes fail in a test.
- [ ] AC2 Oracle table: every RF2 signal decodes a programmatically built response to the J1979 value (incl. 70 with B unsupported, 14#B = 0xFF, 03 = 4).
- [ ] AC3 Refs: `PID:70#A_ACT` round-trips; old `PID:41` pin still renders.
- [ ] AC4 Readiness: shared bit table; pre-ITV tests unchanged and green.
- [ ] AC5 IPT parser: count + pairs, den 0, truncated response rejected; not shown when `09 00` lacks 08.
- [ ] AC6 Simulator end to end: Sensores shows PID 70 signals and 14#B; Health shows IPT rows.
- [ ] AC7 Real car: PID 70 vs `11F0`, 14#B/15#B values, whether `09 08` answers — **manual user verification**.

## Scope reconciliation

Deterministic (headless): RF1-RF6, AC1-AC6. Requires hardware (deferred to the user): AC7.

## Affected files (from `.claude/PROJECT_MAP.md`)

`infrastructure/obd_standard_catalog.json`, `infrastructure/sensor_catalog_schema.ts`, `infrastructure/sensor_catalog_loader.ts`, `infrastructure/odx_formula_strategies.ts`, `obd_standard_catalog.sae_oracle.test.ts`, `core/value_objects/readiness.ts`, new `core/constants/readiness_bits.ts`, ref parsing (`parseRefString`), `services/sensor_reader.ts:readCode`, `lib/explorer_view.ts`, `screens/ExplorerScreen.tsx:ExplorerDetail`, new `application/services/ipt_service.ts`, `screens/HealthScreen.tsx`, `infrastructure/simulation/simulated_ecu_pipe.ts`, `docs/COVERAGE.md`, tests next to each. Grep callers of `parseRefString` and `decodeReadiness` (§35).

Prompt-score (`/prompt-score`, 2026-12-06): Clarity 8 · Specificity 9 · Context 8 · Actionability 8 · Scope 6 (catalog schema change for multi-signal PIDs + mode 09 IPT; RF5 can be split off if 09 08 is not supported) → **7.8/10 PASS**
