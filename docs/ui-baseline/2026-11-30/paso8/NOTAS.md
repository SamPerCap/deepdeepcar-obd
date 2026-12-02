# UI step 8: charts and indicators

## Inventory (before touching anything, commit 8a619fb)

Only two components draw with `react-native-svg`: `components/Gauge.tsx` and `components/LineChart.tsx`. The `HealthCard` bars are `View`s with a % width, not SVG. Drift and the Health/History trends are text (there is no chart).

| Chart | Where | What fails |
|---|---|---|
| `Gauge` | `TelemetryWidgetCard` (vizKind gauge), `DashboardScreen` (LinearView) | Only hub + needle: there is no track arc, no warning/danger zones (the catalog `thresholds` do not reach the component), no min/max labels. The value is printed unrounded (`12.345678 bar`) and at 20 px, below `typography.value`. Fixed width of 200 px. |
| `LineChart` widget | `TelemetryWidgetCard` (vizKind line), 300x120 | Fixed scale `meta.min..meta.max` (e.g. 0..16383 rpm): the line stays flat against the bottom. No grid, axes, unit or min/max. Straight 2 px polyline, no fill. With 1 point it draws nothing (the user does not know whether there is data). NaN in the buffer produces `NaN` in the SVG `points`. |
| `LineChart` Dashboard | `DashboardScreen` LinearView | Same as above; additionally with `sensor.max` absent (`max=0`, `min=0`) the whole line is drawn on the top edge. |
| `LineChart` enlarged | `TelemetryAdvancedScreen` modal, 340x260 | Large chart without a single axis or mark: no value can be read. |
| `LineChart` replay | `RecordingReplay` (History), 300x80 | `pointsUntil` stretches what has been replayed to the full width: the X axis changes scale on every tick. Ignores the times (`tMs`): a gap in the recording is drawn as a straight line crossing it. Exact min/max Y scale without margin (the line touches the edges). No cursor or read-out on touch. |

Common: the whole SVG is recreated on every reading (1-5 Hz) without memoization; no states (no data / one point / out of range).

## What changed

- `lib/chart_scale.ts`: 1/2/5 x 10^n ticks, domain with margin and round edges, hysteresis (only changes if the data goes out or if it would occupy less than half), no negative axis for non-negative data, formatting of ticks, values and time.
- `lib/chart_path.ts`: segments cut by NaN or by a time gap (> 3x the median interval, with a floor of 4 % of the width), monotone curve without overshoot, fill, min/max reduction that preserves peaks and gaps, nearest-point search.
- `lib/gauge_geometry.ts`: arcs, threshold zones and value state.
- `LineChart`: Y axis with unit, `border` grid, gradient under the line, "Esperando datos", a single point as a mark, dashed thresholds, min/max row, cursor with value and time on touch, `React.memo` and grid memoized by domain.
- `Gauge`: rounded track, ring of warning/danger zones, value arc in the color of its zone (starts at 0 if the range is signed), min/max labels, value at 32 with unit, real value even if out of range.
- Home now accumulates history for the line widgets (`hooks/useReadingHistory.ts`, window of 60); before it came out empty.
- Replay: full series with fixed X axis [0, duration], what has been replayed in accent and the rest dimmed; touching shows value and time.

## Screenshots (emulator ddc34, release build of the branch)

| File | Scenario | What is seen |
|---|---|---|
| `inicio-gauge-sindato-healthy.png` | healthy | Gauge without data: track and "—", no needle |
| `inicio-gauge-healthy.png`, `inicio-linea-healthy.png` | healthy | Gauge with value arc; line with 70/80/90 ticks, gradient and min/max |
| `inicio-gauge-consigno-ANTES-fix.png` | overheating | Defect found: trim -100..99 with the arc starting at -100 (fixed: starts at 0) |
| `dashboard-overheating.png`, `dashboard-cursor-ANTES-fix.png` | overheating | Dashboard; before the fix the 3-digit value overlapped the 215 label and the cursor box covered the point (fixed) |
| `historial-replay-ANTES-fix-eje.png`, `historial-replay-ANTES-fix-huecos.png` | recording | Defects: speed 0..50 with an axis of -100..100; initial readings loose as points (fixed) |
| `historial-replay-overheating.png` | recording | Final replay: replayed segment, cursor, time axes |
| `inicio-widgets-overheating.png` | overheating | Final: gauge value under the labels, 0 mark on the trim |

## Not polished

- Live in driving mode has no charts (earlier decision); the enlarged Live modal has not been seen in the emulator because the simulator starts driving (unverified).
- The widget series carry no time (`number[]`): a connection cut is drawn as a continuous segment (see the 90 -> 60 °C jump in `inicio-widgets-overheating.png`, which comes from the previous session's history).
- The catalog only carries thresholds for `IDE00193`; coolant at 108 °C shows "Estado: OK" and no zones. That is catalog data, not the chart's.
- Dashboard repeats the value (gauge + `sensor-value` text).
- With heights of 120 px and ranges like 50..100 only 2 ticks appear.
- Performance at 5 Hz measured by design only (memo), not with a profiler.

## Leftovers fixed (2026-11-30, leftovers branch)

- **Thresholds**: the state of a reading comes from the catalog's `thresholds` field (criteria in `docs/CATALOG_THRESHOLDS.md`); without thresholds it is "No disponible", never "Correcto". Coolant: Revisar from 105 °C, Problema from 108 °C (Dashboard, Home card and overheating alert, which went from 110 to 108). PID 42 uses the alternator profile.
- **Gaps in widgets**: the Home and Live series carry arrival time (`useReadingHistory`); a cut is drawn as a gap.
- **Dashboard**: the value is only painted by the gauge (`sensor-value` removed).
- **Ticks**: `niceTicks` guarantees at least 3 (`MIN_TICKS`).
- **Live modal**: verified with the simulator stopped. Defect found and fixed: "Cerrar" took up the whole height of the modal (`envivo-modal-cerrar-ANTES-fix.png`); final in `envivo-modal-parado-overheating.png`.
- `dashboard-refrigerante-112-problema.png`: overheating at 112 °C, "Estado: Problema", banner and the alert fired at 108 °C.

Still not polished: the Dashboard carries no time in its series (the disk seeding does not filter by sensor, see below); the LineChart threshold line takes the color of the zone ending at that limit (at 108 it comes out amber); performance at 5 Hz without a profiler.
