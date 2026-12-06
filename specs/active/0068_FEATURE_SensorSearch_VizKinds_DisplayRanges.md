# SPEC 0068 — Sensor search, value/state/bits visualizations and physical display ranges

Status: active (implemented; AC6 pending manual verification) · Estimated effort: M (1 day) · Depends on: 0056 (Spanish names, `nameEn`), 0058 («Sensores» search), 0061/0062 (unit names, per-unit DIDs) · Coordinates with: 0066 (per-bit signals of 01/13/41/4F/70; not implemented here)

## Objective

Two user-reported problems with how sensors are found and drawn:

1. **Search.** «Sensores» already has a search box, but it ignores the control-unit name («cuadro», «ABS») and «En vivo» (`TelemetryAdvancedScreen`, where sensors are pinned) has none. Add one search, shared by both lists, that filters as you type.
2. **Visualization.** Bit-field PIDs (unit `flag`) are drawn as a speedometer («6 flag» on a dial), the fuel type (`enum`) and gear are gauges or lines, counters and odometers are line charts, and many gauge/line ranges end at the byte encoding limit (255, 65535, 2^32-1) instead of a physical range: a speedometer to 255 km/h, MAP to 255 kPa, a gearbox chart to 255.

## Audit (catalog state on 2026-12-06, computed with `node`)

- `obd_standard_catalog.json`: 12, 13, 1C, 1D, 1E, 41 (0-4294967295) and 4F are `flag`/`gauge`; 51 is `enum`/`gauge`; 1F, 21, 30, 31, 4D, 4E, 50 are lines of counters/times/distances/calibration constants; 47 gauge/line entries have `max` equal to the decoded maximum raw value (05, 06-09, 0A, 0B, 0C, 0D, 0E, 0F, 10, 14-1B, 22, 23, 24-2B, 2D, 32, 33, 3C-3F, 42, 43, 44, 46, 55-58, 5C, 5E). Percent PIDs 0-100 % also hit the encoding limit, but 100 % is the physical full scale.
- `obdb_did_catalog.json`: 14CB gear line 0-255; 482B@746 compressor clutch «estado» line 0-255; 2353-2357@715 crash counters lines 0-255; 10E0 and 2203@714 odometers and 224B@714 oil wear (km) are lines; 1014@714, 2609@746, 2612@746, 2603@746, 2605@746, 2A10@710 end at the encoding limit; fuel litres gauges (24FC, 14B4, 2206@714, 229A@714) go to 80 L on a 40 L tank.
- `min`/`max` are also the decode validity range (`toOdxFormula` → `normalRange`, Explorer «Responde, valor no válido»): they must not shrink.

## Requirements

- **RF1 Search (pure, `lib/sensor_search.ts`).** `normalizeSearch` (lowercase, accents removed), `sensorSearchFields(def)` = codes (`0C`, `PID:0C`, `PID 0C`, odxId) + texts (Spanish name, English name, unit, control-unit name from `ecuName(def.ecu ?? 7E0)`, category), `matchesSearch(fields, query)`: empty query matches; the whole query without separators matching a code matches («pid0c», «24FC»); otherwise every word must appear in a code or in the texts. Explorer's `matchesQuery` uses it (adds the unit name). `TelemetryAdvancedScreen` gets a search box (`adv-search`) applied after the category chip. Empty result with a query: «Ningún sensor coincide» (both screens).
- **RF2 Viz kinds.** `vizKind` gains `value` (big number + unit, thousands grouped: odometers, counters, times, calibration constants), `state` (labelled enum: label table `states: { basis, labels: { "<raw>": "<Spanish>" } }`; unknown raw → «Código N»; no table → «Valor N») and `bits` (list of flags with «Sí/No»: label table `bits: { basis, flags: [{ bit, label }] }`, bit 0 = LSB of the decoded integer; no table → the raw bits grouped by nibble). Zod: `states` only with `state`, `bits` only with `bits`, `basis` mandatory. Rendered in `TelemetryWidgetCard`, the En vivo detail (`DashboardScreen`) and the «Sensores» detail; one shared text formatter for Explorer rows. Line-only actions («Ampliar») stay line-only.
- **RF3 Reassignments.** 12, 13, 1D, 1E, 41 → `bits` with SAE J1979 PID tables (spark-ignition meaning for 41); 1C, 51 → `state` with the J1979 tables; 4F → `value` (byte A = max equivalence ratio, unit `λ`; bytes B-D are 0066's); 14CB → `state` (0 «N», 1-7 «1ª»-«7ª», 255 «—»); 482B@746 → `state` without table (raw meaning undocumented); 1F, 21, 30, 31, 4D, 4E, 50, 10E0, 2203@714, 224B@714, 2353-2357@715 → `value`.
- **RF4 Display range.** Optional `display: { min, max, basis }` separate from the decode `min`/`max`, inside it, only on `gauge`/`line`. Gauges draw their dial on it (needle clamps, the text keeps the true value); lines keep the data-fitted axis of UI step 8 with the decode range as hard limits (clipping a real out-of-range value would hide a fault) and use the display span for value formatting. Every gauge/line whose `max` is an encoding limit gets one, with the source of the range in `basis` (petrol 1.0 TSI figures: speed 0-220 km/h, barometric 70-110 kPa, MAP 0-250 kPa, rpm 0-8000, tank 0-45 L…).
- **RF5 Catalog test.** Over the three catalogs: no `flag`/`enum`/`estado`/`marcha`/`boolean` unit as `gauge` or `line`; no `gauge`/`line` whose effective display max (`display.max ?? max`) is a bare encoding limit (255, 65535, 2^24-1, 2^32-1) or the decoded maximum raw value, except `%` with max 100 and an explicit allow-list with a reason; every `display` inside the decode range.
- **RF6 Pins.** Pins are refs; a pinned sensor whose kind changed renders with its new body, no migration. `useReadingHistory` keeps recording; only `line` draws it.

## Out of scope

- Per-bit signals, byte offsets, ENUM decode, refs `PID:41#…` (SPEC 0066). The `bits` view takes a label table and a number, so 0066 can feed it per-signal later.
- Display range for lines as a fixed axis (UI step 8 decision stays).
- Search history, fuzzy matching.

## Acceptance criteria

- [x] AC1 `sensor_search.test.ts`: accents/case («presion» finds «Presión»), Spanish and English names, codes «0C»/«24FC»/«pid 0c», unit «km/h», unit names «cuadro» and «ABS», multi-word AND, empty query.
- [x] AC2 `sensor_value_format.test.ts`: state labels (gear 0 → «N», 3 → «3ª», 255 → «—», unknown → «Código 9», no table → «Valor 2»), bits table (PID 13 = 0x03 → B1S1/B1S2 «Sí»), raw bits for 1 and 4 bytes, PID 41 high bytes, value grouping («48.213 km»).
- [x] AC3 `catalog_display.test.ts` (RF5) green; schema rejects `states` on a gauge, a `display` outside the decode range and a `bits` flag above bit 31.
- [x] AC4 Component tests: `TelemetryWidgetCard` renders value/state/bits bodies and no gauge for them; gauge uses the display range; Explorer search by «cuadro» and empty state text; `TelemetryAdvancedScreen` search filters rows and shows «Ningún sensor coincide».
- [x] AC5 `check.ps1` green; `docs/COVERAGE.md` `--check` passes.
- [ ] AC6 Look on the phone (bits list, gear chip, dial ranges, search box) — **manual user verification**.

## Scope reconciliation

Deterministic (headless): RF1-RF6, AC1-AC5. Requires the phone and the car (deferred to the user): AC6.

## Affected files (from `.claude/PROJECT_MAP.md`)

`infrastructure/obd_standard_catalog.json`, `infrastructure/obdb_did_catalog.json`, `infrastructure/sensor_catalog_schema.ts`, `core/value_objects/sensor_definition.ts`, `lib/sensor_display_catalog.ts`, new `lib/sensor_search.ts`, new `lib/sensor_value_format.ts`, `lib/explorer_view.ts`, new `components/SensorValueView.tsx`, `components/TelemetryWidgetCard.tsx`, `screens/DashboardScreen.tsx`, `screens/ExplorerScreen.tsx`, `screens/TelemetryAdvancedScreen.tsx`, new `infrastructure/catalog_display.test.ts`, tests next to each. Callers of `vizKind` grepped: `TelemetryWidgetCard`, `DashboardScreen`, `TelemetryAdvancedScreen` (Ampliar). Not touched: SPEC 0063 files (`dtc_service`, `HealthScreen`, `health_actions`, `history_timeline`, elm327 connector).

Prompt-score (`/prompt-score`, 2026-12-06): Clarity 8 · Specificity 9 · Context 8 · Actionability 8 · Scope 6 (two user requests in one SPEC; search is independent and could be split off) → **7.8/10 PASS**

## Closing notes (2026-12-06)

Implemented in one pass; AC6 (look on the phone) is the user's. 82 catalog entries changed (viz kind, label table or display range; table in the commit report). Review found that the driving view and the Home quick tiles still formatted values themselves (`toFixed + unit`): both now use `lib/sensor_value_format.ts:readingText`, and a bit field with more than two active flags reads «N de M activos» in one line. PID 4F's unit moved from `flag` to `λ` (byte A is the max equivalence ratio), so its SAE oracle row changed too. Oil level 11BA/15A4 keep their encoding-limit max on the explicit allow-list (sensor span undocumented).
