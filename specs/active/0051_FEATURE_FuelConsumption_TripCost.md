# SPEC 0051 — Instantaneous consumption and trip cost (MAF or speed-density)

Status: active (partial: AC6-AC7 pending manual verification) · Estimated effort: M · Depends on: 0044, 0045

## Context

It is not known whether the Ibiza's EA211 reports PID 10 (air flow) even without a physical MAF (roadmap, doubt 2). **Both routes** are implemented and chosen at runtime with the mode 01 support bitmaps (`01 00/20/40`, the same data discovery uses).

## Requirements

- **RF1** `application/services/fuel_consumption.ts` (pure):
  - `chooseFuelRoute`: PID 10 → `maf`; otherwise 0B+0C+0F → `speedDensity`; otherwise `null`.
  - speed-density air = MAP·Vd·VE·(rpm/120)/(R·T), R = 287.05 J/(kg·K); `DEFAULT_ENGINE` 1.0 L, VE 0.85.
  - fuel L/h = air/14.7·(1+trim%)·3600/745; L/100 km = L/h / km/h · 100 with speed ≥ 3 km/h.
  - `TripAccumulator`: trapezoids for liters and km; gaps > 10 s are not integrated; cost = liters × €/L.
- **RF2** `application/services/trip_service.ts`: `readSupportedPids`, `detectFuelRoute` (records the decision with `logDecision`), `readFuelSample` (only the route's PIDs, trims if supported).
- **RF3** «Consumo y coste del trayecto» (Trip consumption and cost) section in `HealthScreen`: editable price (default 1.60 €/L), method shown, instantaneous consumption, totals; one sample (one mutex) every 2 s with chained `setTimeout`; it stops on press, on disconnect and on unmount. Accuracy disclaimer.

## Acceptance criteria

- [x] AC1 Route choice and bitmap decoding (J1979 example).
- [x] AC2 Formulas: oracle with the gas law; trims; non-negative; monotonicity in MAP and rpm (fast-check).
- [x] AC3 Constant 1 h trip: liters, km, cost and average = rate × time.
- [x] AC4 Gaps > 10 s and incomplete samples do not corrupt totals.
- [x] AC5 UI: detects speed-density, shows consumption and totals, Stop halts sampling.
- [ ] AC6 Real route chosen on the Ibiza (PID 10?) — **manual user verification**.
- [ ] AC7 Error against real refuels (needs displacement and whether it is turbo) — **manual user verification**.

## Open doubts

- Exact Ibiza engine (1.0 MPI / 1.0 TSI): changes effective displacement and VE; with a turbo, speed-density with fixed VE underestimates. `EngineProfile` is ready to be made configurable once it is known.
- The price is not persisted between sessions (small improvement).

Prompt-score: Clarity 9 · Specificity 9 · Context 9 · Actionability 9 · Scope 8 → **8.8/10 PASS**

## Closing notes (2026-11-28)

Both routes are tested with synthetic data; neither calibrated with the car.
