# UI architecture review: tabs, sections and scroll length (2026-12-07)

Status: approved and implemented (SPECs 0072-0077, completed 2026-12-07; phone look pending manual user verification). Originally a proposal; the §8 questions were answered: History in Datos, star and pin merged, the sweep in one place, tab names En vivo / Coche / Datos / Ajustes.

Scope read: `CLAUDE.md`, `.claude/PROJECT_MAP.md`, `navigation/RootNavigator.tsx`, `components/MainNavBar.tsx`, every file in `packages/mobile/src/screens/` and the components they mount (paths below are relative to `packages/mobile/src/`). SPEC 0071 (background sweep progress) is being implemented by another session and was not read; where it lands is proposed, not verified.

## 1. How the scroll length was estimated

- Device: 6.1" phone at 393 x 852 dp (Pixel 7 / iPhone 15 class). Usable content height on a tab = 852 - status bar (~30) - `ScreenHeader` (~64) - `MainNavBar` (~72) ≈ **680 dp = 1 screen height (SH)**. Home has `AppHeader` instead of `ScreenHeader` (same order of size).
- Element heights from the tokens and component structure (not measured on the device): `SectionHeader` (icon + title + subtitle) ~56 dp; `ListRow` / `ExplorerRow` / `SensorRow` ~64-72 dp (48 dp touch target + padding); a `HealthSection` card with title, summary, action button and «Más info» ~180 dp collapsed; an `ActionButton` with subtitle ~76 dp; `TelemetryWidgetCard` with a `LineChart` ~220 dp; `VehicleInfoCard` with the wireframe image ~300 dp; text input or chip row ~48-56 dp.
- List lengths: catalogs hold 73 standard PIDs and 40 OBDb DIDs (`node` count of `obd_standard_catalog.json` / `obdb_did_catalog.json`); a car exposes a subset of the first plus raw DIDs found by discovery and, since SPEC 0065, sweep hits. «Sensores» lists everything discovery persisted, including unsupported codes, so its length is N(discovered) rows, not N(catalog).
- Accuracy: ±30 %. Good enough to rank screens; a real-device screenshot pass would settle the numbers (manual user verification).

## 2. Inventory

Tabs today (`MainNavBar.tsx:MAIN_NAV_ITEMS`): Inicio (`Home`), En vivo (`TelemetryAdvanced`), Diagnóstico (`Health`), Historial (`History`), Ajustes (`Settings`). Stacked details: `Dashboard` (sensor detail), `Explorer` («Sensores»), `Devices`, `Logs`, `Diagnostic` (BLE probe), `HistoryDetail`.

### 2.1 Inicio — `screens/HomeScreen.tsx` (one `ScrollView`)

Order when connected (with no link, «Conectar» and «Estado del coche» swap):

| # | Block | Source | Approx. height |
|---|---|---|---|
| 1 | Vehicle card with wireframe and link badge | `VehicleInfoCard` | 300 |
| 2 | «Registro de viaje» (toggle, status, idle-stop chips, export) — SPEC 0069 | `TripLogCard` | 220 |
| 3 | «Estado del coche»: faults panel + battery + coolant cards | `HealthCard` x2 | 420 |
| 4 | «Comprobar»: Leer averías / Chequeo de 2 min / Segunda mano (all three just open Diagnóstico) | `ActionButton` x3 | 290 |
| 5 | «Acceso rápido»: preset chips + 4 tiles + «Ver todos mis favoritos» | `QuickAccessSection` | 350 |
| 6 | «Sensores»: total + 4 counters + «Ver todos los sensores» | `SensorsSummaryCard` | 320 |
| 7 | «Datos en vivo»: 3 pinned widgets with charts | `TelemetryWidgetGrid` | 720 |
| 8 | «Sensores del vehículo»: count + «Ver telemetría en vivo» | inline card | 150 |

**7 section headers, 8 blocks, ≈ 2,800 dp ≈ 4.1 SH.** The pinned widgets, the most glanceable thing in the app, start around 2.7 SH down.

### 2.2 En vivo — `screens/TelemetryAdvancedScreen.tsx` (`FlatList`)

Fixed above the list: `EcuSilentBanner`, `CopilotToggle` (only while driving), search (SPEC 0068), category chips ≈ 110 dp. List: every identified sensor (engine + units, SPEC 0062) as `SensorRow` (value, pin, star, expand-to-chart modal), then footer «Sin identificar» (one row per unidentified code, plain map) and «Más datos» → Sensores. With ~60-100 identified codes: **≈ 6-10 SH**, plus the unidentified footer. While driving (P1-17): `DrivingView` with 2-3 large values only.

### 2.3 Sensores — `screens/ExplorerScreen.tsx` (stacked, `SectionList`)

Fixed above the list: total line, 4 counters (`COUNTER_FILTERS`), copilot toggle, «Reintentar en sesión extendida» (when protected > 0), search, «Sin conexión» note, filter + grouping chips (`CHIP_FILTERS` 4 + `GROUPINGS` 2) ≈ **300-330 dp, ~45 % of the screen**, leaving ~5 visible rows. List header: «Centralitas» collapsible with one identification card per present unit (SPEC 0061; ~250 dp each expanded, 5 units ≈ 1.8 SH). List: every discovered code of every ECU, grouped, including not-supported ones and (since SPEC 0065) sweep hits: **N/10 SH, i.e. tens of screens** for a full discovery. Detail is a modal (`ExplorerDetail`) with live value, normal range, technical fields, pin and star.

### 2.4 Diagnóstico — `screens/HealthScreen.tsx` (one `ScrollView`)

| Group | Sections |
|---|---|
| «Averías» | `DtcSection`: read button; after reading: summary + «Qué hago ahora», one group per unit (SPEC 0063, «Sin averías» per unit), DTC rows, glossary (all lines), freeze frame (one line per PID), «Resultados de autodiagnóstico» (mode 06, one row per test), per-mode errors |
| «Salud del coche» | Chequeo de salud, Pre-ITV (flag), Revisión de segunda mano |
| «Seguimiento e informes» | Consumo y coste del trayecto (SPEC 0051), Evolución (deriva), Informe PDF, «Ver todos los sensores» |

Before any read: 3 group headers + 7 cards + entry ≈ **2.2 SH**. After a fault read with 5 units, ~10-20 mode 06 rows and a freeze frame: **≈ 4-6 SH**; the «Salud» group is pushed below 3 SH.

### 2.5 Historial — `screens/HistoryScreen.tsx`

Per-day `SectionHeader` + `Group` of rows inside a `ScrollView` (capped by `MAX_HISTORY_EVENTS`). Single purpose, length grows with use. Detail: `HistoryDetailScreen` (DTC detail, check, report, recording replay with chart). No trips from SPEC 0069 here.

### 2.6 Ajustes — `screens/SettingsScreen.tsx` (one `ScrollView`)

Adaptador (→ Dispositivos) · Modo copiloto (`CopilotToggle always`) · «Sensores de mi coche» (discovery card: count, other ECUs, «Detectar», progress) · «Grabación y demo» (`RecordingSettingsSection`, simulator scenarios) · «Más opciones» → Collapsible «Opciones avanzadas» (voltage profile, **`DidSweepSection`** with per-unit checkboxes, progress, custom range form, start/rescan; then the **whole engine code list as a plain `.map`** and «Copiar JSON») · Collapsible «Desarrollador» (Logs, BLE diagnostics).

Collapsed: 5 headers ≈ **2 SH**. Advanced open: + ~1.2 SH for voltage + sweep, + one row per engine code (non-virtualized): **3-15+ SH**.

### 2.7 Stacked details

`DashboardScreen` (gauge or line or value/state/bits, one sensor), `DevicesScreen` (scan `SectionList`), `LogsScreen` (filters + `ScrollView` list, «Exportar último viaje», bundle export), `DiagnosticProbeScreen` (developer), `HistoryDetailScreen`.

## 3. Context of use

| Piece | Driving (glance, restricted) | Co-pilot (passenger, 0060) | Parked diagnosis | Rare / advanced |
|---|---|---|---|---|
| Pinned widgets, quick tiles | **primary** | yes | yes | |
| `DrivingView` large values | **primary** | — | | |
| Trip logging start/stop (0069), trip consumption (0051) | start before, stop after; status glance | yes | | export |
| ECU silent / alerts banners | yes | yes | yes | |
| Full sensor list, search, sensor detail (0068) | blocked (paused) | **yes** | yes | |
| Fault read (DTC, per unit 0063), freeze frame | blocked | yes | **primary** | mode 06 details |
| Guided checks (health, pre-ITV, used car), drift, PDF | blocked | partially (health check needs engine running) | **primary** | |
| Unit identification cards (0061) | | | yes | mostly read once |
| Non-engine sensors (0062) | via pins | yes | yes | |
| Discovery «Detectar sensores» | blocked | yes | once per car | |
| DID sweep (0065), its background progress (0071) | paused | allowed by 0060 rules | runs for tens of minutes | **yes** |
| Recording, demo, simulator, logs, BLE probe, bundle | | | | **yes (developer)** |
| History | | | yes | |

Observation: the content the driver needs is spread over Inicio (widgets at 2.7 SH, trip card at 0.5 SH) and En vivo (`DrivingView`). Inicio has **no driving restriction at all** (`HomeScreen.tsx` does not use `useDrivingRestricted`; its «Leer averías» button and the simulator buttons stay active at speed), while the screens the driver does not need (Sensores, Diagnóstico, Ajustes) are the ones that are restricted.

## 4. Problems

### 4.1 Duplication

1. **Two full sensor lists.** En vivo (`TelemetryAdvancedScreen`) and Sensores (`ExplorerScreen`) both list sensors with live values, star, pin, their own search (both added by SPEC 0068 with a shared matcher, `lib/sensor_search.ts`) and their own polling of visible rows. The difference (identified only vs everything discovered) is a filter, not a screen.
2. **Three sensor detail views.** `DashboardScreen` (from widgets, tiles, En vivo rows), the chart modal in `TelemetryAdvancedScreen` (`adv-chart-modal`) and the `ExplorerDetail` modal (normal range, technical fields, fuel cross-check). The «Valor normal» explanation exists only in the last one.
3. **Four entries to Sensores** (`SensorsSummaryCard`, «Sensores del vehículo» card, `ExplorerEntry` in En vivo and in Diagnóstico) plus «Ver todos mis favoritos». Home blocks 6 and 8 both summarize the same catalog.
4. **Two glanceable sets on Home with different rules**: quick tiles (favourites/presets, 4) and pinned widgets (pins, 3), sharing the `HOME_POLL_BUDGET` of 9. Users must learn star vs pin.
5. **Two «trip» features in two tabs**: trip logging (0069, Inicio card, export also in Logs) and trip consumption/cost (0051, Diagnóstico). Neither appears in Historial.
6. **Faults in two places**: Home faults panel (quick read 01 01 + DTC) and Diagnóstico «Averías» (full read); the Home buttons «Leer averías», «Chequeo», «Segunda mano» all `navigate('Health')` to the top of a 2-6 SH page, not to the section.

### 4.2 Long lists and long pages

- Home 4.1 SH; Diagnóstico up to 6 SH; Ajustes with Advanced open up to 15+ SH (non-virtualized engine code list); En vivo 6-10 SH; Sensores tens of SH with a 45 % fixed header.
- Diagnóstico after a read mixes 6 kinds of output (summary, per-unit DTCs, glossary, freeze frame, mode 06, errors) in one card.

### 4.3 Items in the wrong place

- **Unit identification cards (0061) are the list header of Sensores.** A car's units are a «car» concept; their faults are in Diagnóstico, their sweep in Ajustes, their sensors in Sensores. Four places for one unit.
- **Discovery and the DID sweep are in Ajustes.** They are car actions that take minutes and rewrite `discovered_codes`, not preferences. The sweep is nested two levels deep (Ajustes → Opciones avanzadas) and pauses if the group is collapsed.
- **Raw engine code list and JSON copy** sit in «Opciones avanzadas» next to the voltage profile (a real user setting); they are developer output.
- **Pre-ITV / used-car / health check** buttons on Home duplicate Diagnóstico.
- **«Reintentar en sesión extendida»** (advanced, rare) is in the fixed header of Sensores.

### 4.4 Navigation depth and cost

- Five tabs already need `NAV_LABEL_MAX_SCALE` 1.15 (labels do not fit at 130 %); SPEC 0058 refused a sixth.
- Reaching Sensores always costs one stacked push (it is not a tab) and from Diagnóstico/En vivo it sits at the bottom of a long page.
- Reaching a unit's sweep: Ajustes → scroll ~2 SH → expand Advanced → scroll past voltage profile: 2 taps + ~2.5 SH of scrolling.
- Tab switches keep `[Home, tab]` (`switchTab`); Home is never unmounted, so its single `useLiveReadings` loop keeps the 9-code budget wherever the user is (acceptable, but any redesign must keep Home's mount semantics or move `useConnection` out of it).

## 5. Proposed structure

### 5.1 Tabs (4, one purpose each)

The starting idea holds with two changes: History is a segment of «Datos» (it is a record of past readings, not a destination of its own), and trip consumption (0051) joins trip logging.

| Tab | Purpose | Segments | Route kept |
|---|---|---|---|
| **En vivo** | What the car is doing now; the only tab designed for driving | none (one page, ≤ 3 blocks) | `Home` |
| **Coche** | State and identity of this car; parked diagnosis | Resumen · Averías · Salud · Centralitas | `Health` |
| **Datos** | Everything the car can report and what was recorded | Sensores · Viajes · Historial | `Explorer` |
| **Ajustes** | Preferences and tools | none (≤ 4 groups) | `Settings` |

Route names stay (map rule: renaming tab routes breaks `navigate('Health')`); `TelemetryAdvanced` and the `History` tab root are folded in. A `segment` route param gives deep links (`navigate('Health', { segment: 'faults' })`). Four tabs also let the nav labels return to the full font scale.

### 5.2 Rules

1. **R1 — 4 tabs, fixed.** A new feature goes into an existing tab's segment or a stacked detail, never a new tab.
2. **R2 — a tab or segment has at most 4 top-level sections**; a fifth means a new segment or a collapsible collapsed by default.
3. **R3 — first viewport** (~680 dp) shows the screen's primary content or action without scrolling.
4. **R4 — fixed chrome above a list ≤ 25 % of the viewport** (~170 dp): one search field + one chip row; counters become chip labels («Disponibles 42»).
5. **R5 — one list per screen, always virtualized** (`FlatList`/`SectionList`); no `.map` of more than ~20 rows in a `ScrollView`.
6. **R6 — one home per feature.** Other screens link to it (deep link to the segment), never copy it. One sensor detail screen for every entry point.
7. **R7 — advanced and rare tools** (sweep, extended retry, raw code list, JSON, logs, BLE probe, bundle, simulator) are never on a first viewport: they live at depth ≥ 2, inside a collapsed «Avanzado» group or a stacked detail.
8. **R8 — driving**: only En vivo is designed for the moving car; every other screen follows the 0060 rules through `useDrivingRestricted` and shows the `CopilotToggle` once, at the top.

### 5.3 Wireframes

```
EN VIVO (connected, parked or co-pilot)          EN VIVO (driving, not co-pilot)
+-----------------------------------------+      +-----------------------------------+
| DeepDeepCar        [Conectado] [DEMO]   |      | Modo conducción     [Copiloto  o] |
| ! Centralita en silencio (banner)       |      |                                   |
| (o) Grabando viaje 12:40  4,2 L/100 [■] |      |   Temperatura motor               |
|      Sin averías · ver Coche >          |      |        92 °C                      |
| [ widget 1: chart / gauge          ]    |      |   Revoluciones                    |
| [ widget 2                         ]    |      |      2.140 rpm                    |
| [ widget 3                         ]    |      |   Batería                         |
| [tile][tile][tile][tile]  favoritos     |      |      14,2 V                       |
| + Añadir / cambiar  > Datos/Sensores    |      | (o) Grabando viaje 12:40   [■]    |
+-----------------------------------------+      +-----------------------------------+
| En vivo |  Coche  |  Datos  | Ajustes   |
+-----------------------------------------+
Disconnected: the trip bar and widgets are replaced by one «Conectar» card
(Conectar / Emparejar / Probar demo; simulator scenarios in Ajustes).
```

```
COCHE  [Resumen|Averías|Salud|Centralitas]        COCHE > Averías
+-----------------------------------------+      +-----------------------------------+
| SEAT Ibiza 6F  (wireframe, compact 140) |      | [ Leer averías ]   hace 2 h       |
| Averías: 1 confirmada (motor)  >        |      | 1 avería · Qué hago ahora: ...    |
| [Batería 12,6 V] [Motor 90 °C]          |      | v Motor (7E0)        1 confirmada |
| [Leer averías] [Chequeo de 2 min]       |      |     P0301 Fallo cilindro 1  [!]   |
| Centralitas: 5 encontradas  >           |      | > Cuadro, ABS, Climatizador...    |
+-----------------------------------------+      |   sin averías (4)                 |
                                                 | > Condiciones al registrar (FF)   |
COCHE > Salud                                    | > Autodiagnóstico del motor (12)  |
+-----------------------------------------+      | (i) Glosario                      |
| Chequeo de salud           [Empezar]    |      +-----------------------------------+
| Pre-ITV                    [Comprobar]  |
| Revisión de segunda mano   [Revisar]    |      COCHE > Centralitas
| > Evolución (deriva) · Informe PDF      |      +-----------------------------------+
+-----------------------------------------+      | [ Detectar sensores ]  142 datos  |
                                                 | Motor        7E0   3 aver.   >    |
UNIT DETAIL (stacked, from Centralitas)          | Cambio       7E1   ok        >    |
+-----------------------------------------+      | Cuadro       714   ok        >    |
| < Cuadro de instrumentos (714)          |      | Climatizador 746   ok        >    |
| Identificación: ref, hw, sw (card)      |      | > Avanzado: exploración (0065)    |
| Averías: sin averías (última lectura)   |      +-----------------------------------+
| Sensores de esta centralita: 9  >       |
| > Exploración de DIDs  [Explorar]       |
+-----------------------------------------+
```

```
DATOS  [Sensores|Viajes|Historial]               DATOS > Viajes
+-----------------------------------------+      +-----------------------------------+
| [Buscar sensor...                    ]  |      | (o) Viaje en curso 12:40  [Parar] |
| (Todos)(Favoritos)(Disponibles 42)(...) |      | Consumo 4,2 L/100 · coste 1,30 €  |
| v Motor                                 |      | 07/12 18:02  38 min  [Exportar]   |
|   Temperatura motor   92 °C  * pin     |      | 06/12 09:15  12 min  [Exportar]   |
|   Revoluciones      2.140 rpm  *  pin   |      | > Parar solo tras: 5/10/15 min    |
| v Cuadro (714)                          |      +-----------------------------------+
|   Combustible        21 L     *  pin    |
| > Sin identificar (17)                  |      DATOS > Historial = today's History
| > No compatibles / protegidos (60)      |      (per-day timeline, recordings replay)
+-----------------------------------------+
Tap a row -> one sensor detail (Dashboard screen + normal range + technical fields).
«Reintentar en sesión extendida» moves into the «Protegidos» group header.
```

```
AJUSTES
+-----------------------------------------+
| Adaptador          Dispositivos  >      |
| Modo copiloto                  [  o]    |
| Coche: sistema de carga (perfil)  >     |
| Grabación y demo                  >     |
| > Desarrollador: registros, BLE,        |
|   lista de códigos, JSON, paquete       |
+-----------------------------------------+
```

### 5.4 Where each recent feature lands

| Feature | Today | Proposed |
|---|---|---|
| 0060 co-pilot | toggle on 4 screens (while driving) + Ajustes | unchanged rules; toggle in En vivo driving view and at the top of restricted screens; Ajustes keeps `always` |
| 0061 unit identification | Sensores list header | Coche → Centralitas → unit detail |
| 0062 non-engine sensors | En vivo + Sensores lists | Datos → Sensores, grouped by unit; pinnable to En vivo |
| 0063 unit faults + mode 06 | Diagnóstico «Averías» card | Coche → Averías, groups collapsed, faultless units in one line, mode 06 and freeze frame collapsed |
| 0068 search + value/state/bits | two searches, three detail views | one search (Datos → Sensores), one detail screen |
| 0069 trip logging | Home card + Logs export | En vivo trip bar (status, stop) + Datos → Viajes (list, export, idle setting) |
| 0051 trip consumption | Diagnóstico | merged into the same trip bar / Viajes |
| 0065 DID sweep | Ajustes → Opciones avanzadas | Coche → Centralitas → «Avanzado» (all units) and unit detail (one unit) |
| 0071 background progress | (in progress) | a global strip like `EcuSilentBanner` while running, tapping opens Centralitas; confirm once 0071 lands |

## 6. Driving mode (0060 rules kept)

Unchanged: `useDrivingRestricted` is the only gate; driving enters > 5 km/h and exits ≤ 1 km/h; co-pilot lifts restrictions only, is memory-only and reset by `connectWithStages`.

| Screen | Driving (not co-pilot) | Co-pilot |
|---|---|---|
| En vivo | `DrivingView` (2-3 large values from pins) + trip bar (stop allowed, start allowed) + banners; no lists, no chips | full page |
| Coche (all segments) | read-only view of the last results; «Leer», «Empezar», «Detectar», «Explorar» disabled with `DRIVING_BLOCKED_MESSAGE` (as `HealthScreen` today); a running trip can be stopped | everything |
| Datos → Sensores | list visible, polling and search paused (as `ExplorerScreen` today) | everything |
| Datos → Viajes / Historial | read-only, export blocked | everything |
| Ajustes | copilot toggle and read-only; discovery/sweep disabled; sweep pauses (0065) | everything |

New: Inicio/En vivo gets the restriction it lacks today (its fault-read and simulator buttons are active at speed).

## 7. Migration plan (S/M SPECs, in order)

Order: skeleton first (no behaviour change), then the biggest duplication, then the driving-facing tab, then Coche, then compaction, then advanced tools once 0071 has landed. Every SPEC must start after `sweep-background` (0071) is committed: it is editing `packages/` now and probably the navigator and Settings.

| SPEC | Size | Content | Files (from the map) |
|---|---|---|---|
| **0072** Navigation shell | M | 4 tabs (Inicio label kept until 0074), `SegmentedControl` UI component, `segment` param + deep links; Coche = `HealthScreen` split into «Averías» / «Salud»; Datos = `ExplorerScreen` as tab root with «Sensores» / «En vivo» (temporary: `TelemetryAdvancedScreen` body) / «Historial»; Home buttons deep-link to the segment | `navigation/RootNavigator.tsx:withTabBar`, `navigation/types.ts:RootStackParamList`, `components/MainNavBar.tsx:MAIN_NAV_ITEMS`/`switchTab`/`NAV_LABEL_MAX_SCALE`, new `components/ui/SegmentedControl.tsx`, `screens/HealthScreen.tsx`, `screens/ExplorerScreen.tsx`, `screens/TelemetryAdvancedScreen.tsx`, `screens/HistoryScreen.tsx`, `screens/HomeScreen.tsx` (navigate targets), new `screens/DataScreen.tsx` |
| 0073 One sensor list, one detail | M | Merge the En vivo list into Datos → Sensores (live values, pin, star, unidentified group); compact header (R4, counters as chips; extended retry into the «Protegidos» group); one detail screen (`DashboardScreen` gains «Valor normal», technical fields, fuel cross-check; `ExplorerDetail` modal and `adv-chart-modal` removed); `ExplorerEntry` removed | `screens/ExplorerScreen.tsx`, `screens/TelemetryAdvancedScreen.tsx` (removed except `DrivingView`), `screens/DashboardScreen.tsx`, `lib/sensors_view.ts`, `lib/explorer_view.ts`, `hooks/useExplorerReadings.ts`, `components/ExplorerEntry.tsx`, `lib/fuel_crosscheck.ts` (caller), `lib/sensor_meaning.ts` (caller) |
| 0074 En vivo tab | M | Home becomes «En vivo»: connect card when disconnected, trip bar (0069 + 0051 consumption), fault status line, pinned widgets + quick tiles as one panel (budget 9 kept), `DrivingView` + driving restriction on this tab; vehicle card, actions, sensors summary and catalog card leave Home | `screens/HomeScreen.tsx`, `components/TripLogCard.tsx`, `components/QuickAccessSection.tsx`, `components/TelemetryWidgetGrid.tsx`, `components/SensorsSummaryCard.tsx` (removed), `hooks/useTripMonitor.ts`, `screens/HealthScreen.tsx:TripSection` (moved), `lib/quick_access.ts:HOME_POLL_BUDGET`, `store/driving_store.ts:useDrivingRestricted` |
| 0075 Coche: Resumen + Centralitas | M | Resumen segment (compact vehicle card, fault status, health cards, quick actions); Centralitas segment with per-unit rows and a stacked unit detail (identification, that unit's faults, link to its sensors); discovery moves here from Ajustes | `components/VehicleInfoCard.tsx`, `components/UnitCardsSection.tsx`, `lib/unit_card_view.ts:unitCards`, `lib/unit_dtc_view.ts:groupDtcsByUnit`, new `screens/UnitDetailScreen.tsx`, `screens/SettingsScreen.tsx` (discovery card out), `services/discovery_runner.ts` (caller only), `navigation/types.ts` |
| 0076 Averías compaction | S | `DtcSection` to its own component; per-unit groups collapsible, faultless units in one line, freeze frame and mode 06 collapsed, glossary in `MoreInfo` | `screens/HealthScreen.tsx:DtcSection`, `lib/unit_dtc_view.ts:monitorRows`, `components/ui/MoreInfo.tsx`, `components/ui/SettingsGroup.tsx:Collapsible` |
| 0077 Advanced tools + Ajustes cleanup | S/M | `DidSweepSection` moves to Centralitas «Avanzado» and unit detail (pause-on-unmount rule re-checked), 0071 progress strip global; engine code list + JSON to Desarrollador (virtualized); Ajustes ≤ 4 groups (R2) | `components/DidSweepSection.tsx`, `store/did_sweep_store.ts`, `services/did_sweep_runner.ts` (callers only), 0071 component (to be read), `screens/SettingsScreen.tsx`, `components/RecordingSettingsSection.tsx`, `components/VoltageProfileSection.tsx` |

Each SPEC moves content without changing services, transport or polling semantics (`useLiveReadings`, `usePollingActive`, mutex). Docs site (`docs/index.html`) gets one row per SPEC; `docs/COVERAGE.md` is not affected (no new readable value).

## 8. Open questions for the user

1. History inside Datos (proposed) or kept under Coche (it is mostly fault reads and checks)?
2. Merge star and pin into one concept («fijar en En vivo» with large/small size), or keep favourites (tiles) and pins (widgets) separate as today?
3. Should the sweep be reachable from the unit detail at all, or only from one «Avanzado» place?
4. Is a fourth tab label «Datos» clear enough, or «Sensores» (the word already used)?
