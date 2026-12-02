# UI visual baseline — 2026-11-30

Screenshots of the current UI (commit `fb3f641`) before the UI evolution: intent-based navigation, History/Explorer, connection stages and tokens.

## How they were taken

- Emulator: AVD `ddc34`, `system-images;android-34;google_apis;x86_64`, profile `pixel_6` (1080x2400, 420 dpi), WHPX acceleration.
- App: debug build from `.\scripts\dev.ps1 -Avd ddc34`. Metro was started separately with `--clear`, because the shared cache resolved `@react-native/js-polyfills` in the main checkout's `node_modules` and the bundle failed. In the developer menu **JS Dev Mode** was turned off (`__DEV__ = false`). That way LogBox does not appear: with the simulator connected it emits hundreds of `readCode failed ... Request Out Of Range` and covered the tab bar.
- In each scenario: force stop, open the app, Home → "Más escenarios" (More scenarios) → scenario → "Leer averías" (Read faults) → walk through the screens. Capture with `adb exec-out screencap -p`.
- The simulator starts **driving** (speed > 0). That is why Health shows "En marcha: detén el coche para usar esto" (Driving: stop the car to use this) and disables its actions, and Live enters "Modo conducción" (Driving mode). In the three scenarios it looks like this; it is not a capture failure.

## Files

`<screen>-<scenario>.png`; scenarios `healthy`, `mil_on` and `weak_battery`, plus `home-desconectado.png`.

| Screen | File | What it is |
|---|---|---|
| Home | `home-*` | Top, after "Leer averías" |
| Home (widgets) | `home-widgets-*` | Home scrolled: battery, coolant and pinned widgets |
| Diagnostics | `diagnostico-*` | Health → "Averías (DTC)" card after tapping "Leer" |
| Health | `salud-*` | Health scrolled: check, consumption, drift, PDF |
| Live | `envivo-*`, `envivo-scroll-*` | Advanced telemetry (driving mode) |
| Dashboard | `dashboard-*` | Detail of a pinned widget ("Presión Refrigerante HVAC") |
| Settings | `ajustes-*` | Settings, top |
| Recordings | `grabaciones-*` | "Grabación y demo" section of Settings. It fits in the same view, so it is almost identical to `ajustes-*`. "Grabar sesiones" is off, hence "Sin grabaciones" appears. |

Bluetooth Diagnostics and Logs (development links in Settings) were not captured.

## Surface contrast

WCAG ratios computed with the tokens in `theme/tokens.ts`:

| Pair | Ratio |
|---|---|
| `surface` / `bg` | **1.07:1** |
| `surface2` / `surface` | **1.09:1** |
| `surface2` / `bg` | 1.16:1 |
| `muted` / `surface` | 5.82:1 |
| `fg` / `surface` | 15.28:1 |
| `accent` / `surface` | 10.39:1 |
| `danger` / `surface` | 5.06:1 |
| white / `danger` (error pill) | **3.71:1** |

- The cards barely separate from the background. What delimits them is the `rgba(255,255,255,0.16)` border. It is most noticeable in `home-widgets-*`: the large pinned-widget cards without data are almost black blocks about 450 px tall, with a gray dot and a dash.
- `surface2` (the "Identificación" pill on Home and the status pills) is barely distinguishable from `surface`.
- In `envivo-*` all cards have the same flat tone and centered gray text. No hierarchy highlights the value.
- `dashboard-*`: the red pill "Lectura fuera de límites o sin datos" (Reading out of limits or without data) carries small white text on `danger`, at 3.71:1. It does not reach the 4.5:1 required for normal text.
- The main Home button ("Leer averías", with `accentDim` and accent border) does stand out. The secondary ones blend in with the informational cards, because they have the same surface and the same border.

## Text sizes

- The tokens set a `caption` minimum of 14, but in `screens/` and `components/` (excluding tests) there are 31 literal `fontSize` values below 14: 2 of 10, 11 of 11, 5 of 12 and 13 of 13. They are in SettingsScreen, TelemetryAdvancedScreen, HomeScreen, AppHeader, HealthCard, TelemetryWidgetCard, TelemetryWidgetGrid, VehicleInfoCard, ThemedDialog, DevicesScreen, LogsScreen and DiagnosticProbeScreen.
- `salud-*` and `diagnostico-*`: the gray italic notices ("Orientativo…", "La gravedad es una orientación…", "Estimación…") are long paragraphs in small `muted` type. That is exactly the text that qualifies the result. At a glance, they are around 12-13 sp (unverified).
- `ajustes-*`: small helper texts ("Se aplica a partir de la próxima conexión", "Sin grabaciones", "En marcha: detén el coche…"). Half a screen is left empty below.
- Home header: the subtitle "TELEMETRÍA OBD" in spaced small caps and the "DEMO" / "Conectado · OBD-II" pills are small for the information they give (link state).
- The large values (14.2 V, 64 °C on Home; card titles) read well.
- In `envivo-*` the missing value ("—") appears at the same size a real one would have and the unit goes beside it ("— bar", "— mA", "— boolean").

## Where "no data" looks like "OK"

1. **`envivo-*` and `home-widgets-*`, "Anclado ✓" (Pinned)**: the accent-colored mark next to a widget **without a reading** reads as "all correct". No label says "No disponible"; only a dash and a gray dot.
2. **`diagnostico-mil_on`**: in Health, the "Averías (DTC)" card shows nothing. "Leer" is disabled because the car is driving. In contrast, Home (`home-mil_on`) says "Problema · 1 avería confirmada · Testigo de motor encendido. Además, 1 pendiente." Whoever enters Health sees a clean card with no "unread" state, which looks like "no faults". In the first pass of `healthy`, "No hay averías registradas ni pendientes" did appear, so the text depends on when it is tapped.
3. **`home-weak_battery`**: "Tensión de batería **OK**", 13.4 V in green. With the engine running it may be correct, but the scenario promises a "voltage alert" and the low resting voltage appears nowhere. Whoever opens the app in this scenario only sees "OK".
4. **Coolant temperature "OK"** at 38-39 °C with a cold engine (`home-widgets-*`): green "OK" for an engine not yet at operating temperature. Debatable, but green here conveys "fine" without nuance.
5. **Inconsistency in the opposite direction, `dashboard-*`**: the same PID that the ECU does not support (in the log, `Request Out Of Range`) appears as **"Estado: Error"** with a red pill on the Dashboard, and as a neutral gray dot on Home. "Not supported", "no data yet" and "error" are not distinguished.
6. **`home-*`, "Vehículo sin identificar"** (Vehicle not identified) after "Leer averías" (whose subtitle promises "VIN en unos segundos"). It is neutral, but does not say whether the VIN was tried and failed or was not read.
7. **`ajustes-*`, "Sin grabaciones"** in `muted`, without explaining that "Grabar sesiones" is off (the switch is right above, but they are not related).

## Other observations

- Stacked screens (Health, Live, Settings, Dashboard): the bottom tab bar disappears and only back remains. With "back" from Home the app exits.
- The system status bar appears **white** over a dark app (top strip of all captures).
- Live's driving mode ("only the essentials") shows only the three pinned HVAC widgets, all three without data. The "essential" comes out empty while Home does have battery and coolant.
