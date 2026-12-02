# SPEC 0025: Architecture Contract (Revlink design system + navigation shell, mobile)

Port to `packages/mobile` (React Native/Expo) of the SPEC 0018 (web) design system. Pure presentation; zero new domain logic except the re-exposure documented in §0.2. Exact contract so that **Tests and Dev work in parallel on disjoint files (co-located `*.test.tsx` tests vs `src/`) with green-on-the-first-try**.

Conventions confirmed against the real `packages/mobile` code (not assumed):
- **Co-located tests**: `jest.config.js` has `roots: ['<rootDir>/src']`, `testMatch: ['**/*.test.tsx','**/*.test.ts']`. Each test goes next to the file it tests (`.test.tsx`). There is NO `tests/unit/`.
- `preset: 'jest-expo'`, global 80% `coverageThreshold` on statements/branches/functions/lines. `collectCoverageFrom: ['src/**/*.{ts,tsx}', ...]` with the SPEC 0024 exclusions. **The new components of this SPEC (tokens, AppHeader, HealthCard) are NOT excluded → they must be covered by their tests.**
- Alias `@/*` → `packages/mobile/src/*` in `tsconfig.json`, `babel.config.js`, `jest.config.js`.
- `connectionStatus` lives in `useDeviceStore` (`'connected' | 'disconnected' | 'connecting'`). Presentation components receive it **by prop** (pattern already used by `VehicleInfoCard`), and do NOT access the store inside (SRP/testability).
- `react-native-svg@13.9.0`, `expo-splash-screen`, `expo-status-bar` are ALREADY deps. `expo-font` and `@expo-google-fonts/*` are **NOT installed** (verified: `node_modules/expo-font` absent).

---

## 0. Critical findings that Tests MUST resolve (FR ↔ AC8 collisions)

### 0.1 Existing tests that assert the OLD scaffold surface are REWRITTEN (not "kept green as is")

AC8 demands "116/116 + the new ones, all green". But **two** existing test files assert exactly the UI that this SPEC redesigns. They are direct analogs of finding §0 of SPEC 0018 (an asserted `'Coche'` broke FR2). They are not regressions: they are legitimate updates to the contract of those two components, the responsibility of Tests.

**`src/screens/HomeScreen.test.tsx` (REWRITTEN by Tests):** the following assertions stop being valid and are replaced (see §7 for the new ones):
- `getByTestId('home-welcome')` / `getByText('Bienvenido a Coche')` → the welcome disappears; it is replaced by the `AppHeader` brand ("DeepDeepCar").
- `getByText('Estado: disconnected' | 'Estado: connected' | 'Estado: connecting')` → the `Estado: <x>` text disappears from `VehicleInfoCard` (replaced by the badge, §4).
- `getByTestId('home-devices-button')` → replaced by the quick-action `home-action-pair` (navigates to Devices the same way).

  Assertions that **DO survive unchanged** (Dev must preserve these testIDs/behavior): `sensor-menu-item-IDE00193/IDE00201/IDE00202`, navigation to `Dashboard` with `SENSOR_CATALOG[0]`, and `home-diagnostic-button` → `navigation.navigate('Diagnostic')` (see §6, reachability decision).

**`src/components/VehicleInfoCard.test.tsx` (REWRITTEN by Tests):**
- `getByText('Seat Ibiza 6F')` and `getByText('MQB A0')` → **SURVIVE** (Dev keeps them as their own `Text` nodes, §4). AC3.
- `getByText('Estado: disconnected')` → **removed**; replaced by the badge (`vehicle-link-badge-label` = `'Sin enlace'`, §4).
- `getByTestId('vehicle-3d-placeholder')` + `getByText('Modelo 3D — próximamente')` → **SURVIVE** (Dev keeps `<Vehicle3D />` inside the card, §4).

**All the other test files (the remaining 20) are NOT touched and stay green.** In particular `useConnection.test.ts` (6 tests, §0.2), `SensorMenu.test.tsx`, `DevicesScreen.test.tsx`, `DiagnosticProbeScreen.test.tsx`, `Vehicle3D.test.tsx`, `Gauge/BooleanIndicator`, the BLE/UDS infra of 0024, etc.

> **Main trap (without this there is no green-on-the-first-try):** Dev must NOT try to preserve the old assertions of those two files; Tests rewrites them. And Tests must NOT rewrite any other file.

### 0.2 `useConnection` exposes no imperative trigger for AC6; `reconnect` is re-exposed (mount behavior preserved)

AC6 demands that the "Conectar/Reconectar" quick-action **invoke the real function of `useConnection`** (verified mock), without `setTimeout`. Today `useConnection(): { error }` runs `reconnect()` **only in the mount `useEffect`**; there is no invocable function.

**Resolution (Dev):** minimal refactor that exposes `reconnect` **preserving byte-for-byte the observable mount behavior** (the 6 tests of `useConnection.test.ts` stay intact and green). See the exact signature in §5.4. It is a re-exposure of existing logic, NOT new domain logic (documented delta, not a silent patch).

---

## 1. oklch → sRGB conversion table (FR1): verifiable method

**Method (reproducible by Dev and Tests independently):** OKLCh → OKLab (`a = C·cos(h°)`, `b = C·sin(h°)`) → linear sRGB with Björn Ottosson's canonical matrices → sRGB gamma → **per-channel clamp to [0,1]** (no gamut-mapping by chroma reduction; plain clamp) → `round(×255)`. `L%` is divided by 100. Reference script (Node, no dependencies); it produces EXACTLY the values of the table:

```js
function oklchToRgb(Lpct, C, hDeg) {
  const L = Lpct / 100, h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h), b = C * Math.sin(h);
  const l_ = L + 0.3963377774*a + 0.2158037573*b;
  const m_ = L - 0.1055613458*a - 0.0638541728*b;
  const s_ = L - 0.0894841775*a - 1.2914855480*b;
  const l = l_**3, m = m_**3, s = s_**3;
  let R =  4.0767416621*l - 3.3077115913*m + 0.2309699292*s;
  let G = -1.2684380046*l + 2.6097574011*m - 0.3413193965*s;
  let B = -0.0041960863*l - 0.7034186147*m + 1.7076147010*s;
  const g = c => { c = Math.min(1, Math.max(0, c)); return c <= 0.0031308 ? 12.92*c : 1.055*Math.pow(c,1/2.4) - 0.055; };
  return [R,G,B].map(c => Math.round(g(c)*255));
}
```

**Table of exact values (binding oracle: Dev and Tests use THESE, they do not recompute by eye):**

| CSS token | oklch | hex | rgb |
|---|---|---|---|
| `--bg` | `oklch(13% 0.02 255)` | `#03080f` | `rgb(3,8,15)` |
| `--bg-wash` | `oklch(16% 0.03 235)` | `#010f18` | `rgb(1,15,24)` |
| `--surface` | `oklch(18% 0.024 255)` | `#0a121c` | `rgb(10,18,28)` |
| `--surface-2` | `oklch(22% 0.03 255)` | `#111b28` | `rgb(17,27,40)` |
| `--fg` | `oklch(93% 0.01 255)` | `#e3e8ef` | `rgb(227,232,239)` |
| `--muted` | `oklch(65% 0.02 255)` | `#87909c` | `rgb(135,144,156)` |
| `--accent` | `oklch(78% 0.16 195)` | `#00d6d7` | `rgb(0,214,215)` |
| `--data-2` / `--warn` | `oklch(80% 0.15 80)` | `#f0b135` | `rgb(240,177,53)` |
| `--success` | `oklch(74% 0.16 150)` | `#51c672` | `rgb(81,198,114)` |
| `--danger` | `oklch(64% 0.21 25)` | `#f14445` | `rgb(241,68,69)` |

**Tokens with alpha** (RN supports `rgba()` strings; they are used as canonical for clarity, not 8-digit hex):

| CSS token | Formula | RN value (canonical) |
|---|---|---|
| `--border` | `oklch(100% 0 0 / 8%)` | `rgba(255,255,255,0.08)` |
| `--border-strong` | `oklch(100% 0 0 / 14%)` | `rgba(255,255,255,0.14)` |
| `--accent-dim` | accent @14% | `rgba(0,214,215,0.14)` |
| `--accent-line` | accent @55% | `rgba(0,214,215,0.55)` |
| `--success-dim` | success @14% | `rgba(81,198,114,0.14)` |
| `--warn-dim` | warn @14% | `rgba(240,177,53,0.14)` |
| `--danger-dim` | danger @14% | `rgba(241,68,69,0.14)` |

> Note: the per-channel clamp brings `--accent` R to 0 (outside the sRGB gamut at 195°); this is intentional and deterministic. These are decorative dark-UI colors; no gamut-mapping is applied.

---

## 2. `src/theme/tokens.ts` (NEW: Dev): exact exported shape

```ts
/** Revlink palette converted from oklch() to sRGB (SPEC 0025 §1). Exact values, not approximated. */
export const colors = {
  bg: '#03080f',
  bgWash: '#010f18',
  surface: '#0a121c',
  surface2: '#111b28',
  fg: '#e3e8ef',
  muted: '#87909c',
  border: 'rgba(255,255,255,0.08)',
  borderStrong: 'rgba(255,255,255,0.14)',
  accent: '#00d6d7',
  accentDim: 'rgba(0,214,215,0.14)',
  accentLine: 'rgba(0,214,215,0.55)',
  data2: '#f0b135',
  success: '#51c672',
  successDim: 'rgba(81,198,114,0.14)',
  warn: '#f0b135',
  warnDim: 'rgba(240,177,53,0.14)',
  danger: '#f14445',
  dangerDim: 'rgba(241,68,69,0.14)',
} as const;

/** Spacing scale (px). */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

/** Border radii. `md`/`sm` port --radius/--radius-sm; `pill` for pills. */
export const radii = {
  sm: 9,
  md: 14,
  pill: 999,
} as const;

/** Typographic family names (match the exports of @expo-google-fonts). */
export const fonts = {
  display: 'Orbitron_700Bold',
  displayBold: 'Orbitron_800ExtraBold',
  mono: 'JetBrainsMono_500Medium',
  monoRegular: 'JetBrainsMono_400Regular',
  body: 'System',
} as const;

export type Colors = typeof colors;
export type ColorToken = keyof Colors;
export type Spacing = typeof spacing;
export type Radii = typeof radii;
export type Fonts = typeof fonts;
```

No `default export`. No `any`. The key names are stable (Tests asserts them one by one).

---

## 3. `src/components/AppHeader.tsx` (NEW: Dev): header + pill + menu

### 3.1 Exported constants (pure oracles for Tests)

```ts
import type { ConnectionStatus } from '@/store/device_store';

/** Connection pill labels per state (ported from topnav.js CONN_PILL_LABELS). */
export const CONN_PILL_LABELS: Record<ConnectionStatus, string> = {
  connected: 'Conectado · OBD-II',
  connecting: 'Sincronizando…',
  disconnected: 'Sin enlace',
};

/** Color of the pill's dot/icon per state. */
export const CONN_PILL_COLORS: Record<ConnectionStatus, string> = {
  connected: colors.success,     // #51c672
  connecting: colors.warn,       // #f0b135
  disconnected: colors.muted,    // #87909c
};

/** Navigation targets of the menu. */
export type HeaderNavTarget = 'Home' | 'Devices' | 'TelemetryAdvanced' | 'Settings';

export interface HeaderMenuItem {
  key: HeaderNavTarget;
  label: string;
  /** true = placeholder with no destination screen yet (Phases 3-4 of the roadmap). */
  placeholder: boolean;
}

/** The 4 menu links, in order. "Cerrar sesión" is rendered separately, disabled. */
export const HEADER_MENU_ITEMS: readonly HeaderMenuItem[] = [
  { key: 'Home', label: 'Home', placeholder: false },
  { key: 'Devices', label: 'Dispositivos', placeholder: false },
  { key: 'TelemetryAdvanced', label: 'Telemetría avanzada', placeholder: true },
  { key: 'Settings', label: 'Ajustes', placeholder: true },
];
```

### 3.2 Props

```ts
export interface AppHeaderProps {
  /** Real connection state (HomeScreen reads it from the store and passes it). */
  connectionStatus: ConnectionStatus;
  /**
   * Invoked when a menu link is pressed. HomeScreen decides the effect:
   * 'Devices' → navigates; 'Home' → closes (you are already in Home); 'TelemetryAdvanced'
   * and 'Settings' → no-op (placeholder). The menu always closes after pressing.
   */
  onNavigate: (target: HeaderNavTarget) => void;
}

export function AppHeader({ connectionStatus, onNavigate }: AppHeaderProps): React.JSX.Element;
```

### 3.3 Exact rendered structure (load-bearing testIDs and texts)

- `<View testID="app-header">` (background `colors.surface`, bottom border `colors.border`, `flexDirection:'row'`, `alignItems:'center'`, `justifyContent:'space-between'`), wrapped by `react-native-safe-area-context` `SafeAreaView` edges `['top']` (avoids overlap with the status bar).
  - **Brand** (left): `<View>`:
    - `<Text testID="app-header-brand" style={{fontFamily: fonts.display, color: colors.fg}}>DeepDeepCar</Text>`
    - `<Text testID="app-header-tag" style={{fontFamily: fonts.mono, color: colors.accent}}>TELEMETRÍA OBD</Text>`
  - **Connection pill** (center/right): `<View testID="conn-pill" accessibilityRole="text" accessibilityLabel={`Estado de conexión: ${CONN_PILL_LABELS[connectionStatus]}`}>`:
    - `<View testID="conn-pill-dot" style={{backgroundColor: CONN_PILL_COLORS[connectionStatus], width:6, height:6, borderRadius:radii.pill}} />`
    - `<Text testID="conn-pill-label" style={{color: colors.fg}}>{CONN_PILL_LABELS[connectionStatus]}</Text>`
  - **Menu trigger** (right): `<Pressable testID="header-menu-trigger" accessibilityRole="button" accessibilityLabel="Abrir menú" onPress={() => setMenuOpen(true)}>` with avatar `<Text>DC</Text>` (color `colors.accent`, background `colors.accentDim`).
- **Dropdown menu**: conditional rendering `menuOpen && (…)` (NOT `Modal`, for test simplicity under jest-expo). Local `useState<boolean>` `menuOpen`.
  - `<Pressable testID="header-menu-backdrop" onPress={() => setMenuOpen(false)} style={StyleSheet.absoluteFill}>` (translucent backdrop).
  - `<View testID="header-menu">` (panel `colors.surface2`, border `colors.borderStrong`, `radii.sm`), absolute position below the trigger. Content:
    - For each `item` of `HEADER_MENU_ITEMS`:
      `<Pressable testID={`header-menu-item-${item.key}`} accessibilityRole="button" onPress={() => { setMenuOpen(false); onNavigate(item.key); }}>`
        `<Text style={{color: colors.fg}}>{item.label}</Text>`
        `{item.placeholder && <Text testID={`header-menu-item-${item.key}-note`} style={{color: colors.muted}}>Próximamente</Text>}`
    - Log out (disabled, no destination, there is no auth):
      `<View testID="header-menu-logout" accessibilityRole="button" accessibilityState={{ disabled: true }}>`
        `<Text style={{color: colors.danger, opacity: 0.5}}>Cerrar sesión</Text>`

**Test rules (AppHeader.test.tsx):**
- AC2: render `<AppHeader connectionStatus={s} onNavigate={jest.fn()} />` with `s ∈ {connected, connecting, disconnected}`; primary assertion `getByTestId('conn-pill-label').props.children === CONN_PILL_LABELS[s]`; secondary assertion (color) `getByTestId('conn-pill-dot')` `toHaveStyle({ backgroundColor: CONN_PILL_COLORS[s] })`.
- AC7: press `header-menu-trigger` → opens; assert the presence of the 4 `header-menu-item-*` + `header-menu-logout` with `accessibilityState.disabled === true`; then press `header-menu-item-Devices` → `expect(onNavigate).toHaveBeenCalledWith('Devices')`.

---

## 4. `src/components/VehicleInfoCard.tsx` (MODIFIED: Dev): redesigned hero

**Props: UNCHANGED** with respect to the current file (keeps compatibility with HomeScreen's call-site):

```ts
export interface VehicleInfoCardProps {
  vehicle: string;            // 'Seat Ibiza 6F'
  platform: string;          // 'MQB A0'
  connectionStatus: ConnectionStatus;
}
```

**Exported constants (oracle for Tests):**
```ts
/** Hero link badge labels (ported from topnav.js HERO_BADGE_LABELS). */
export const HERO_BADGE_LABELS: Record<ConnectionStatus, string> = {
  connected: 'Enlace activo',
  connecting: 'Sincronizando…',
  disconnected: 'Sin enlace',
};

/** Badge color per state. */
export const HERO_BADGE_COLORS: Record<ConnectionStatus, string> = {
  connected: colors.success,
  connecting: colors.warn,
  disconnected: colors.muted,
};
```

**Exact rendered structure:**
- `<View testID="vehicle-info-card">` (background `colors.surface`, border `colors.borderStrong`, `radii.md`, padding `spacing.xl`):
  - **Link badge** (top): `<View testID="vehicle-link-badge">`:
    - `<View testID="vehicle-link-badge-dot" style={{backgroundColor: HERO_BADGE_COLORS[connectionStatus], ...}} />`
    - `<Text testID="vehicle-link-badge-label" style={{color: HERO_BADGE_COLORS[connectionStatus]}}>{HERO_BADGE_LABELS[connectionStatus]}</Text>`
  - `<Vehicle3D />`: **kept** (preserves `vehicle-3d-placeholder` + copy 'Modelo 3D — próximamente' from SPEC 0009).
  - Eyebrow: `<Text style={{fontFamily: fonts.mono, color: colors.accent}}>VEHÍCULO</Text>`
  - `<Text testID="vehicle-name" style={{fontFamily: fonts.displayBold, color: colors.fg}}>{vehicle}</Text>` ← its own `Text` node, text = `'Seat Ibiza 6F'` (AC3).
  - **Meta chips** (`flexDirection:'row'`, `flexWrap:'wrap'`):
    - Platform chip: `<View style={chip}><Text style={{color: colors.muted}}>Plataforma</Text><Text testID="vehicle-platform" style={{color: colors.fg}}>{platform}</Text></View>` ← `platform` in its own `Text`, text = `'MQB A0'` (AC3).
    - VIN chip: `<Text style={{color: colors.muted}}>VIN</Text><Text style={{color: colors.fg}}>—</Text>`
    - Plate chip: `<Text style={{color: colors.muted}}>Matrícula</Text><Text style={{color: colors.fg}}>—</Text>`

**The text `Estado: <status>` is NOT rendered.** (Its replacement is the badge.)

**Test rules (VehicleInfoCard.test.tsx REWRITTEN):**
- `getByText('Seat Ibiza 6F')`, `getByText('MQB A0')`, `getByTestId('vehicle-3d-placeholder')`, `getByText('Modelo 3D — próximamente')` → present (AC3 + SPEC 0009).
- For each state `s`: `getByTestId('vehicle-link-badge-label').props.children === HERO_BADGE_LABELS[s]`.
- Optional negative assertion: `queryByText('Estado: disconnected') === null`.

---

## 5. `src/screens/HomeScreen.tsx` (MODIFIED: Dev): composition

### 5.1 Local constants (exact)

```ts
const VEHICLE = 'Seat Ibiza 6F';   // already existing, kept
const PLATFORM = 'MQB A0';         // already existing, kept

/** Definitions of the 2 health cards (no real DID → permanent nodata). */
const HEALTH_CARD_DEFS = [
  { testID: 'health-card-battery', label: 'Voltaje de batería', unit: 'V' },
  { testID: 'health-card-coolant', label: 'Temperatura del refrigerante', unit: '°C' },
] as const;

/** Connect button label depending on the state. */
function connectActionLabel(status: ConnectionStatus): string {
  return status === 'connected' ? 'Dispositivo conectado' : 'Reconectar dispositivo';
}
```

### 5.2 Composition (exact order, inside `<View testID="home-screen" style={{flex:1, backgroundColor: colors.bg}}>`):

1. `<AppHeader connectionStatus={connectionStatus} onNavigate={handleNavigate} />`
2. `<ScrollView testID="home-scroll" contentContainerStyle={{padding: spacing.lg, gap: spacing.lg}}>`:
   1. `<VehicleInfoCard vehicle={VEHICLE} platform={PLATFORM} connectionStatus={connectionStatus} />`
   2. **Health cards** (2): `HEALTH_CARD_DEFS.map(def => <HealthCard key={def.testID} testID={def.testID} label={def.label} unit={def.unit} state="nodata" />)`
   3. **Quick actions** (3, section `<View testID="home-quick-actions">`):
      - `home-action-connect` (primary): see §5.3.
      - `home-action-pair` (ghost): `onPress={() => navigation?.navigate('Devices')}`. Label `'Emparejar nuevo dispositivo'`, sub `'Escanea y conecta un adaptador OBD-II'`.
      - `home-action-clear-dtc` (danger, **disabled**): `disabled`, `accessibilityState={{ disabled: true }}`. Label `'Borrar códigos DTC'`; accessible/visible note `<Text testID="home-action-clear-dtc-note">Requiere lectura/borrado de DTC (Modo 03/04 UDS), no implementado todavía</Text>` (AC5).
   4. **Alerts panel** (`<View testID="home-alerts-panel">`, FR7):
      - Header `<Text>Alertas recientes del motor</Text>` + `<Text testID="home-alerts-count">0</Text>`.
      - `<Text testID="home-alerts-empty">Sin códigos activos. Todo en rango.</Text>`
   5. **`<SensorMenu sensors={SENSOR_CATALOG} onSelect={handleSelect} />`**: kept (preserves `sensor-menu-item-*` + navigation to Dashboard, SPEC 0008).
   6. **BLE Diagnostic link** (utility, see §6): `<Pressable testID="home-diagnostic-button" onPress={() => navigation?.navigate('Diagnostic')}><Text>Diagnóstico BLE (RF7)</Text></Pressable>`: **testID kept** so as not to break its existing test and to keep `DiagnosticProbeScreen` accessible.

`handleSelect` unchanged (`navigation?.navigate('Dashboard', { sensor })`).

`handleNavigate` (maps the header menu):
```ts
const handleNavigate = (target: HeaderNavTarget): void => {
  if (target === 'Devices') navigation?.navigate('Devices');
  // 'Home' → no-op (already in Home). 'TelemetryAdvanced'/'Settings' → placeholder, no-op (Phases 3-4).
};
```

`HomeScreen` keeps accepting an optional `navigation` (`Partial<HomeScreenProps>`) to mount in tests without a navigator.

### 5.3 Connect quick-action (AC6): exact wiring

```ts
const connectionStatus = useDeviceStore((s) => s.connectionStatus);
const { reconnect } = useConnection();   // ← useConnection re-exports reconnect (§0.2)
// ...
<Pressable
  testID="home-action-connect"
  accessibilityRole="button"
  onPress={() => { void reconnect(); }}
>
  <Text testID="home-action-connect-label">{connectActionLabel(connectionStatus)}</Text>
</Pressable>
```

- There is **no** `setTimeout` nor simulation. `reconnect()` runs the real logic (getSavedDevices + BLEScanner + store), which updates `connectionStatus` → it is reflected in the header pill and the hero badge automatically via prop.
- **Test (HomeScreen.test.tsx):** `jest.mock('@/hooks/useConnection', () => ({ useConnection: () => ({ error: null, reconnect: mockReconnect }) }))`; press `home-action-connect` → `expect(mockReconnect).toHaveBeenCalled()`. (Mocking the hook module isolates HomeScreen from the real implementation; `useConnection.test.ts` tests the real one separately.)

### 5.4 `src/hooks/useConnection.ts` (MODIFIED: Dev): exact signature that preserves the 6 mount tests

```ts
export interface UseConnectionResult {
  error: Error | null;
  reconnect: () => Promise<void>;   // ← NEW
}

export function useConnection(): UseConnectionResult {
  const [error, setError] = useState<Error | null>(null);
  const setConnectionStatus = useDeviceStore((s) => s.setConnectionStatus);
  const setConnectedDeviceName = useDeviceStore((s) => s.setConnectedDeviceName);

  // Body IDENTICAL to the current one, parameterizing the cancellation signal.
  const runReconnect = useCallback(
    async (isCancelled: () => boolean): Promise<void> => {
      let savedDevices;
      try {
        savedDevices = await getSavedDevices();
      } catch {
        return;
      }
      const mostRecent = savedDevices[0];
      if (!mostRecent || isCancelled()) {
        setConnectionStatus('disconnected');
        return;
      }
      setConnectionStatus('connecting');
      try {
        const scanner = new BLEScanner();
        await scanner.connect(mostRecent.address);
        if (isCancelled()) return;
        setConnectedDeviceName(mostRecent.name);
        setConnectionStatus('connected');
      } catch (connectError) {
        if (isCancelled()) return;
        setConnectionStatus('disconnected');
        setError(connectError instanceof Error ? connectError : new Error(String(connectError)));
      }
    },
    [setConnectionStatus, setConnectedDeviceName]
  );

  const reconnect = useCallback((): Promise<void> => runReconnect(() => false), [runReconnect]);

  useEffect(() => {
    let cancelled = false;
    void runReconnect(() => cancelled);
    return () => { cancelled = true; };
  }, [runReconnect]);

  return { error, reconnect };
}
```

- The **mount** behavior (auto-reconnect + `cancelled` guard in cleanup) is identical → the 6 tests of `useConnection.test.ts` stay green **without touching them**.
- `reconnect()` (for the button) runs with `isCancelled = () => false` (an explicit user call is never auto-cancelled).

---

## 6. `src/components/HealthCard.tsx` (NEW: Dev): `nodata` state

### 6.1 Props

```ts
export type HealthState = 'ok' | 'warn' | 'danger' | 'nodata';

export interface HealthCardProps {
  /** Required: root testID; sub-elements derive `${testID}-value` / `-status` / `-bar-fill`. */
  testID: string;
  label: string;
  /** Value to display; in 'nodata' it is ignored and '—' is painted. */
  value?: string;
  unit?: string;
  /** Defaults to 'nodata'. */
  state?: HealthState;
  /** Bar fill 0..1; defaults to 0. In 'nodata' always 0. */
  fraction?: number;
}

export function HealthCard(props: HealthCardProps): React.JSX.Element;
```

### 6.2 Exported constants

```ts
/** Status chip text per state. */
export const HEALTH_STATUS_LABELS: Record<HealthState, string> = {
  ok: 'OK', warn: 'Aviso', danger: 'Crítico', nodata: 'Sin datos',
};

/** Chip color per state. 'nodata' → muted (no alarm color). */
export const HEALTH_STATUS_COLORS: Record<HealthState, string> = {
  ok: colors.success, warn: colors.warn, danger: colors.danger, nodata: colors.muted,
};
```

### 6.3 Render contract (with `state='nodata'`, which is how HomeScreen uses it)

- `<View testID={testID}>` (background `colors.surface`, border `colors.border`, `radii.md`, padding `spacing.lg`):
  - Header: `<Text style={{color: colors.muted}}>{label}</Text>` + chip `<Text testID={`${testID}-status`} style={{color: HEALTH_STATUS_COLORS[state]}}>{HEALTH_STATUS_LABELS[state]}</Text>`.
  - Value: `<Text testID={`${testID}-value`} style={{fontFamily: fonts.mono, color: colors.fg}}>{state === 'nodata' ? '—' : (value ?? '—')}</Text>`.
    - Unit: rendered **only** if `state !== 'nodata'` and there is a `unit` (in nodata the unit is NOT shown).
  - Bar: `<View style={track}><View testID={`${testID}-bar-fill`} style={{width: `${(state === 'nodata' ? 0 : (fraction ?? 0)) * 100}%`, backgroundColor: colors.accent}} /></View>`.

**Test rules (HealthCard.test.tsx), AC4:**
- `<HealthCard testID="hc" label="Voltaje de batería" unit="V" state="nodata" />`:
  - `getByTestId('hc-value').props.children === '—'` (no number).
  - `getByTestId('hc-status').props.children === 'Sin datos'`.
  - `getByTestId('hc-bar-fill')` `toHaveStyle({ width: '0%' })`.
  - `queryByText('V') === null` (unit hidden in nodata).
- (Future parameterization, optional) `state='ok'`, `value='12.4'`, `unit='V'`, `fraction=0.8` → value '12.4', status 'OK', chip color success, bar 80%.

---

## 7. Rewrite of the colliding tests (Tests): new contract

### `src/components/VehicleInfoCard.test.tsx` (REWRITTEN)
Covers AC3 + badge. See §4 "Test rules". No `Estado:`.

### `src/screens/HomeScreen.test.tsx` (REWRITTEN)
Store reset in `afterEach` (same as today). Cases:
1. Mounts without crashing; `getByTestId('home-screen')`.
2. `AppHeader` present: `getByText('DeepDeepCar')` (brand, replaces the welcome).
3. **AC2 via composition**: `useDeviceStore.setState({connectionStatus:'connected'})` → `getByTestId('conn-pill-label').props.children === 'Conectado · OBD-II'`; likewise 'connecting'/'disconnected'.
4. Nodata health cards: `getByTestId('health-card-battery-value').props.children === '—'`, `getByTestId('health-card-coolant-status').props.children === 'Sin datos'`.
5. **AC6**: mock of `@/hooks/useConnection` → press `home-action-connect` → `mockReconnect` called; and an assertion that no timer is used (`jest.useFakeTimers` not needed; verifying the direct call is enough).
6. **AC5**: `getByTestId('home-action-clear-dtc').props.accessibilityState.disabled === true` + `getByTestId('home-action-clear-dtc-note')` present with the exact text.
7. Pair: press `home-action-pair` with `navigation={{navigate: jest.fn()}}` → `navigate('Devices')`.
8. FR7 alerts: `getByTestId('home-alerts-empty').props.children === 'Sin códigos activos. Todo en rango.'`.
9. **Preserved from SPEC 0008/0024**: `sensor-menu-item-IDE00193/IDE00201/IDE00202` present; press IDE00193 → `navigate('Dashboard', {sensor: SENSOR_CATALOG[0]})`; press `home-diagnostic-button` → `navigate('Diagnostic')`.

### NEW test files (Tests)
- `src/theme/tokens.test.ts`: assert EACH value of `colors` (§2) one by one + presence of `spacing`/`radii`/`fonts` with their keys. **Anchor of AC1** (palette converted correctly).
- `src/components/AppHeader.test.tsx`: AC2 + AC7 (§3.3).
- `src/components/HealthCard.test.tsx`: AC4 (§6.3).

---

## 8. Font loading (FR2): `src/App.tsx` (MODIFIED: Dev), manual-verify

Isolated from the test tree: **no test imports `App.tsx`**, and the components reference `fonts.*` as *strings* (RN falls back to the default font if it is not loaded) → the tests do not depend on `@expo-google-fonts`. This is deliberate: font loading is the only **manual-verify** point (AC9-adjacent).

```tsx
import React, { useCallback } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts, Orbitron_700Bold, Orbitron_800ExtraBold } from '@expo-google-fonts/orbitron';
import { JetBrainsMono_400Regular, JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono';
import { RootNavigator } from '@/navigation/RootNavigator';

void SplashScreen.preventAutoHideAsync();   // at module level, before the component

export default function App(): React.JSX.Element | null {
  const [fontsLoaded, fontError] = useFonts({
    Orbitron_700Bold, Orbitron_800ExtraBold,
    JetBrainsMono_400Regular, JetBrainsMono_500Medium,
  });

  const onLayoutRootView = useCallback(async () => {
    if (fontsLoaded || fontError) {
      await SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    return null;   // splash stays visible
  }

  return (
    <View style={{ flex: 1 }} onLayout={onLayoutRootView}>
      <SafeAreaProvider>
        <NavigationContainer>
          <RootNavigator />
        </NavigationContainer>
      </SafeAreaProvider>
    </View>
  );
}
```

- `fontError` is included in the guard: if the webfonts fail to load, the app starts anyway (with fallback) and does not stay on the splash forever.
- The loaded font names (`Orbitron_700Bold`, etc.) match EXACTLY the `fonts` strings in `tokens.ts`.

**Deps to add to `packages/mobile/package.json` → `dependencies`** (versions aligned with Expo SDK 49):
```json
"expo-font": "~11.4.0",
"@expo-google-fonts/orbitron": "^0.2.3",
"@expo-google-fonts/jetbrains-mono": "^0.2.3"
```
Dev runs `npm install` at the root after editing `package.json`. `@expo-google-fonts/*` is already in the `transformIgnorePatterns` whitelist of `jest.config.js` (verified). **`app.json` requires NO changes** (the `@expo-google-fonts` packages are loaded via `useFonts`, with no config-plugin nor `expo-font` plugin in SDK 49). If `npm install` did not resolve the packages in this environment, it is a build blocker (not a test one); report it, do not fake it.

---

## 9. FR8 (scanlines): **explicitly DEFERRED**

**Decision (Architect):** FR8 (decorative `scanlines` overlay with `react-native-svg`) is **deferred** to a later polish SPEC. Justification: purely cosmetic value, verifiable only manually (it contributes to no testable AC), and its correct implementation as an overlay over `ScrollView` (absolute positioning, `pointerEvents="none"`, `<Pattern>`/`repeating` pattern in native SVG) adds layout risk with no return within the M budget, which already carries custom fonts + color conversion + rewriting 2 suites. The SPEC authorizes this explicit deferral (FR8 "evaluate whether it fits in size M … if the Architect considers it out of budget, it is explicitly deferred … documented as such"). **It is not silently omitted: it is recorded here as pending work for a future polish SPEC.**

---

## 10. File-by-file plan (owner)

| File | Action | Owner |
|---|---|---|
| `packages/mobile/src/theme/tokens.ts` | **NEW**: colors/spacing/radii/fonts (§2) | Dev |
| `packages/mobile/src/components/AppHeader.tsx` | **NEW**: header + pill + menu (§3) | Dev |
| `packages/mobile/src/components/HealthCard.tsx` | **NEW**: nodata health card (§6) | Dev |
| `packages/mobile/src/components/VehicleInfoCard.tsx` | **MODIFIED**: redesign with tokens + badge; props unchanged; keeps `<Vehicle3D />` (§4) | Dev |
| `packages/mobile/src/screens/HomeScreen.tsx` | **MODIFIED**: composes AppHeader + hero + 2 HealthCard + 3 quick-actions + alerts + keeps SensorMenu + Diagnostic link (§5) | Dev |
| `packages/mobile/src/hooks/useConnection.ts` | **MODIFIED**: re-exports `reconnect`, mount preserved (§5.4) | Dev |
| `packages/mobile/src/App.tsx` | **MODIFIED**: font loading + splash (§8, manual-verify) | Dev |
| `packages/mobile/package.json` | **MODIFIED**: +`expo-font`, +`@expo-google-fonts/orbitron`, +`@expo-google-fonts/jetbrains-mono` (§8) | Dev |
| `packages/mobile/src/theme/tokens.test.ts` | **NEW**: exact values (§7, AC1 anchor) | Tests |
| `packages/mobile/src/components/AppHeader.test.tsx` | **NEW**: AC2 + AC7 (§3.3) | Tests |
| `packages/mobile/src/components/HealthCard.test.tsx` | **NEW**: AC4 (§6.3) | Tests |
| `packages/mobile/src/components/VehicleInfoCard.test.tsx` | **REWRITTEN**: AC3 + badge; no `Estado:` (§4/§7) | Tests |
| `packages/mobile/src/screens/HomeScreen.test.tsx` | **REWRITTEN**: composition + AC2/AC5/AC6/FR7 + preserved 0008/0024 (§7) | Tests |
| **All the other `*.test.*` (20 files)** | **UNTOUCHED**: they must stay green (AC8) | — |

**NOT touched**: `packages/backend/**` (design reference), `DevicesScreen.tsx` (only a navigation destination; its restyle is a future roadmap phase; AC1 applies only to the files THIS SPEC modifies: `HomeScreen.tsx` + `VehicleInfoCard.tsx`), nor `jest.config.js` (the new components must be covered, not excluded).

---

## 11. Risks + mitigation (trivial cost)

1. **Old scaffold tests (§0.1)**: the main trap (analogous to 0018 §0). Mitigation: the 2 files are rewritten; the other 20 are not touched. Without this, there is no green-on-the-first-try.
2. **AC6 without a trigger in `useConnection` (§0.2)**: mitigation: re-expose `reconnect` with mount preserved; HomeScreen.test mocks the hook module. Cost: ~10-line refactor, zero observable change on mount.
3. **`@expo-google-fonts`/`expo-font` not installed**: mitigation: isolated loading in `App.tsx` (no test imports it); components use font strings (native fallback). The tests pass even if the packages are missing; only the APK build needs them (manual-verify). Declare them in `package.json` + `npm install`.
4. **80% coverage on the new files**: tokens/AppHeader/HealthCard are NOT excluded from `collectCoverageFrom` → their tests (§7) must exercise the branches (the 3 pill states, the 4 HealthCard states, menu open/close). Covered in the test rules.
5. **`MQB A0` / `Seat Ibiza 6F` as concatenated nodes**: AC3 would break if they went inside a `Text` with more text. Mitigation: each in its own `Text` (§4). Reflected in the contract.
6. **Reachability of `DiagnosticProbeScreen`**: the redesign removes the scaffold's loose buttons; so as not to orphan the FR7 probe screen (SPEC 0024, already shipped), the `home-diagnostic-button` link is **kept** as a utility in the body (§5.2.6). Architect decision (see report); if the user prefers to move it to the header menu or remove it, it is a 1-line adjustment.
7. **Menu as conditional render, not `Modal`**: avoids RN `Modal` portal quirks under jest-expo; the test opens the menu with a press before querying its items (§3.3).

No circular import: `tokens.ts` imports nothing from the project; `AppHeader`/`HealthCard`/`VehicleInfoCard` import `tokens` and store types; `HomeScreen` imports the three + `useConnection` + `SensorMenu`. Single direction.
