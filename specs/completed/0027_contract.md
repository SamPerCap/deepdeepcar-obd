# SPEC 0027 — Architecture Contract (Revlink retheme of secondary screens + native header)

Purely presentational retheme of `DevicesScreen`, `DashboardScreen` (only its own chrome), `DiagnosticProbeScreen`, `AlertBanner` and the native stack header (`RootNavigator`), replacing the scaffold hex values with tokens from `@/theme/tokens` (SPEC 0025). **Zero new domain logic.** Exact contract so that **Tests and Dev work in parallel on disjoint files (`*.tsx` vs `*.test.tsx`) with green-on-the-first-try** (CLAUDE.md §4.2).

Conventions confirmed against the real code (not assumed):
- Co-located tests: `jest.config.js` → `roots: ['<rootDir>/src']`, `testMatch: ['**/*.test.tsx','**/*.test.ts']`. Each test next to its file. There is NO `tests/unit/`.
- `preset: 'jest-expo'`, global `coverageThreshold` 80%. The 5 touched source files are NOT excluded from `collectCoverageFrom` → their tests must cover the new branches (banner severities, probe disabled state, dashboard disconnected state).
- Alias `@/*` → `packages/mobile/src/*`.
- The `toHaveStyle` matcher is ALREADY used in the repo (`AppHeader.test.tsx:46`) → available; it flattens style arrays (`[styles.x, {backgroundColor}]`), so it works for nodes with composite style.
- Available tokens (verbatim from `tokens.ts`): `colors.{bg,bgWash,surface,surface2,fg,muted,border,borderStrong,accent,accentDim,accentLine,data2,success,successDim,warn,warnDim,danger,dangerDim}`, `spacing.{xs4,sm8,md12,lg16,xl20,xxl24}`, `radii.{sm9,md14,pill999}`, `fonts.{display,displayBold,mono,monoRegular,body}`.
- **`tokens.ts` is NOT modified.** Every need is covered with existing tokens (verified below, no tone is missing).

---

## 0. Architect decisions (orchestrator sanity-check)

### 0.1 FR4 — `AlertBanner` text color: **`colors.bg` (dark), NOT white/`colors.fg`**

The SPEC offered "`colors.fg` or fixed white" — **both are light and FAIL** on the `warn` background. WCAG contrast (relative luminance, text on a solid background):

| Background | Light text (`#fff`/`fg`) | Dark text (`colors.bg` #03080f) |
|---|---|---|
| `colors.warn` `#f0b135` (Warning) | **≈1.9 : 1** ❌ (fails even 3:1) | **≈10.4 : 1** ✅ AAA |
| `colors.danger` `#f14445` (Error) | ≈3.7 : 1 ⚠️ (fails AA normal text) | **≈5.3 : 1** ✅ AA |

A single text color cannot serve both bright backgrounds well; **dark** text passes AA on both, light text fails on the amber. **Decision: `text.color = colors.bg`.** No AC asserts the text color (AC4 only looks at `backgroundColor`), so this does not affect the green; it is a quality/accessibility decision. If the user prefers white for brand consistency (at the cost of contrast), it is a 1-line change — flag it.

### 0.2 FR2 — `DashboardScreen` gets a dark background (`colors.bg`), with a sequencing caveat vs SPEC 0026

The primary button pattern ported from `HomeScreen` (translucent `backgroundColor: colors.accentDim` + `accentLine` border + `accent` text) **only reads correctly on a dark background**; on white it looks washed out. For the "Reconectar" (Reconnect) button and the status text (`colors.fg`/`muted`) to be legible, the 3 screens receive `backgroundColor: colors.bg`.

**Caveat (to sanity-check):** `Gauge`/`LineChart`/`BooleanIndicator` (owned by SPEC 0026 FR7, **out of scope here**) still use scaffold colors (`#2f6fed`, `#333`, `#fff`) — verified on disk. By darkening the Dashboard background NOW, those widgets will keep their light/dark colors over black until 0026 rethemes them; some internal dark text (e.g. `#333`) will have low contrast **transiently**. The SPEC explicitly decouples the order with respect to 0026 and bounds Dashboard to "chrome", so I assume this transient as acceptable. Alternative if the orchestrator prefers: do NOT darken the Dashboard background in this SPEC and defer it to 0026 (but then the ported primary button looks washed out). **Chosen: darken now.**

### 0.3 FR5 — Native header title font: `fonts.mono` (JetBrainsMono_500Medium)

FR5 allows `fonts.mono` or `fonts.display`. I choose **`fonts.mono`**: the titles are of variable length (e.g. "Corriente N280 Compresor"), and `fonts.display` (Orbitron, very wide) would truncate. `fonts.mono` is more legible in the header.

**Reliability of `headerTitleStyle.fontFamily` in `@react-navigation/native-stack`:** it IS respected, BUT only if the font is loaded by `expo-font`/`useFonts`. `App.tsx` (SPEC 0025 §8) already loads `JetBrainsMono_500Medium` (= `fonts.mono`) → it renders. If it were not loaded, it silently falls back to the system font (does not break). **Gotcha applied:** do NOT combine `fontWeight` with `fontFamily` in `headerTitleStyle` — the family already encodes the weight (`_500Medium`); adding `fontWeight` causes resolution conflicts in some versions. That is why `headerTitleStyle = { fontFamily: fonts.mono }` **without** `fontWeight`. It is manual-verify (AC7); the unit test only asserts the option value (§6).

### 0.4 Necessary additions (not "new hex values": they are tokens on nodes that today have no color)

Several nodes today declare no color (they inherit black on scaffold white). When moving to a dark background, they MUST receive a token or they become invisible. These additions are **mandatory** even though they do not appear in the SPEC's hex list:
- Root containers → `backgroundColor: colors.bg`.
- Titles/names/values with no color → `colors.fg`.
- `TextInput` (Diagnostic) → `color: colors.fg`, `backgroundColor: colors.surface2`, and JSX prop `placeholderTextColor={colors.muted}`.

---

## 1. `DevicesScreen.tsx` (MODIFIED — Dev) — exhaustive mapping (FR1, AC1)

List of forbidden hex values AC1: `['#2f6fed','#fff','#c62828','#e8f0fe','#eee','#666','#999']`.

| Node / style key | Current value | Target token | Note |
|---|---|---|---|
| `container.backgroundColor` | (none) | **`colors.bg`** | mandatory addition (§0.4) |
| `title.color` | (none, black) | **`colors.fg`** | mandatory addition |
| `scanButton.backgroundColor` | `#2f6fed` | **`colors.accentDim`** | + `borderWidth: StyleSheet.hairlineWidth`, `borderColor: colors.accentLine` (HomeScreen primary pattern §reference) |
| `scanButtonText.color` | `#fff` | **`colors.accent`** | |
| `error.color` | `#c62828` | **`colors.danger`** | |
| `deviceRow.backgroundColor` | (none) | **`colors.surface2`** | FR1 "rows → surface2" |
| `deviceRow.borderBottomColor` | `#eee` | **`colors.border`** | |
| `deviceRowSelected.backgroundColor` | `#e8f0fe` | **`colors.accentDim`** | FR1 "selected row → accentDim" |
| `deviceName.color` | (none, black) | **`colors.fg`** | mandatory addition |
| `deviceRssi.color` | `#666` | **`colors.muted`** | |
| `deviceStatus.color` | `#2f6fed` | **`colors.accent`** | FR1 "status → accent" |
| `empty.color` | `#999` | **`colors.muted`** | |

**New testIDs (so that AC1 can verify the `Pressable` nodes, not reachable by text):**
- Add `testID="scan-button"` to the scan button's `Pressable`.
- Add `testID={`device-row-${item.id}`}` to the row `Pressable` of the `renderItem`.

**Spacing/radii (token-purity, no AC asserts them — use these exact ones to avoid drift):** `padding:16→spacing.lg`; `scanButton.paddingVertical:12→spacing.md`, `borderRadius:8→radii.md`; `spinner.marginTop:12→spacing.md`; `error.marginTop:12→spacing.md`; `deviceRow.paddingVertical:12→spacing.md`, `paddingHorizontal:8→spacing.sm`; `deviceStatus.marginTop:2` (no token → leave `2`); `empty.marginTop:24→spacing.xxl`; `title.marginBottom:16→spacing.lg`.

---

## 2. `DashboardScreen.tsx` (MODIFIED — Dev, only its `StyleSheet`) — FR2, AC2

List of forbidden hex values AC2: `['#666','#2f6fed','#fff']`. **DO NOT touch `Gauge`/`LineChart`/`BooleanIndicator`** (SPEC 0026 FR7).

| Node / style key | Current value | Target token | Note |
|---|---|---|---|
| `container.*` (ScrollView) | (no bg) | **add `backgroundColor: colors.bg` to the `ScrollView`'s `style`** (not to `contentContainerStyle`) | §0.2; fills the whole area |
| `title.color` | (none) | **`colors.fg`** | mandatory addition |
| `reading.color` | (none) | **`colors.fg`** | mandatory addition (Dashboard's own node, not Gauge's) |
| `status.color` | `#666` | **`colors.muted`** | |
| `reconnect.backgroundColor` | `#2f6fed` | **`colors.accentDim`** | + `borderWidth: StyleSheet.hairlineWidth`, `borderColor: colors.accentLine` |
| `reconnectText.color` | `#fff` | **`colors.accent`** | |

**testIDs:** none new. `reconnect-button` already exists; `dashboard-title` already exists; the status text and the button label are reached by text (§5).

**Spacing/radii:** `container.padding:16→spacing.lg`; `title.marginBottom:16→spacing.lg`; `reading.marginTop:8→spacing.sm`; `status.marginBottom:8→spacing.sm`; `reconnect.paddingVertical:12→spacing.md`, `paddingHorizontal:24→spacing.xxl`, `borderRadius:8→radii.md`, `marginTop:12→spacing.md`.

---

## 3. `DiagnosticProbeScreen.tsx` (MODIFIED — Dev) — FR3, AC3

List of forbidden hex values AC3: `['#555','#ccc','#2f6fed','#a9bdea','#fff','#e8f5e9','#2e7d32','#1b5e20','#4c7c50','#c62828']`.

| Node / style key | Current value | Target token | Note |
|---|---|---|---|
| `container.backgroundColor` | (none) | **`colors.bg`** | mandatory addition |
| `title.color` | (none) | **`colors.fg`** | mandatory addition |
| `subtitle.color` | `#555` | **`colors.muted`** | |
| `label.color` | `#555` | **`colors.muted`** | |
| `input.borderColor` | `#ccc` | **`colors.borderStrong`** | visible border over dark |
| `input.color` | (none) | **`colors.fg`** | mandatory addition (typed text) |
| `input.backgroundColor` | (none) | **`colors.surface2`** | field affordance over dark |
| `<TextInput placeholderTextColor>` | (prop absent) | **`placeholderTextColor={colors.muted}`** | JSX prop, not style |
| `probeButton.backgroundColor` | `#2f6fed` | **`colors.accentDim`** | + `borderWidth: StyleSheet.hairlineWidth`, `borderColor: colors.accentLine` |
| `probeButtonDisabled.backgroundColor` | `#a9bdea` | **`colors.surface2`** | + `borderColor: colors.border` |
| `probeButtonText.color` | `#fff` | **`colors.accent`** | |
| `result.backgroundColor` | `#e8f5e9` | **`colors.successDim`** | + `borderWidth: StyleSheet.hairlineWidth`, `borderColor: colors.success` (defines the card over dark) |
| `resultLabel.color` | `#2e7d32` | **`colors.success`** | |
| `resultValue.color` | `#1b5e20` | **`colors.fg`** | headline value, maximum legibility (same language as HealthCard: colored label, fg value) |
| `resultRaw.color` | `#4c7c50` | **`colors.muted`** | |
| `error.color` | `#c62828` | **`colors.danger`** | |

**New testID:** add `testID="probe-button"` to the probe's `Pressable` (to assert normal and disabled bg). `probe-result`, `probe-result-value`, `probe-result-raw`, `probe-error` already exist and are kept.

**Spacing/radii:** `container.padding:16→spacing.lg`; `title.marginBottom:8→spacing.sm`; `subtitle.marginBottom:20→spacing.xl`; `label.marginBottom:4→spacing.xs`; `input.borderRadius:8→radii.sm`, `paddingHorizontal:12→spacing.md`, `paddingVertical:10` (no token → leave `10`), `marginBottom:16→spacing.lg`; `probeButton.paddingVertical:12→spacing.md`, `borderRadius:8→radii.md`; `spinner.marginTop:12→spacing.md`; `result.marginTop:20→spacing.xl`, `padding:16→spacing.lg`, `borderRadius:8→radii.md`; `resultLabel.marginBottom:4→spacing.xs`; `error.marginTop:16→spacing.lg`.

---

## 4. `AlertBanner.tsx` (MODIFIED — Dev) — FR4, AC4

| Element | Current value | Target |
|---|---|---|
| `backgroundColor` (line 24) | `severity === 'Warning' ? '#f59e0b' : '#c62828'` | **`severity === 'Warning' ? colors.warn : colors.danger`** |
| `styles.text.color` | `#fff` | **`colors.bg`** (§0.1, contrast decision) |
| `styles.banner.borderRadius` | `8` | `radii.sm` (optional token-purity) |
| `styles.banner.padding` | `12` | `spacing.md` (optional) |
| `styles.banner.marginVertical` | `8` | `spacing.sm` (optional) |

`testID="alert-banner"` is kept. Props and behavior (`visible`, `message`, `severity`, `return null`) **unchanged**. Import `colors`, `spacing`, `radii` from `@/theme/tokens`.

---

## 5. `RootNavigator.tsx` (MODIFIED — Dev) — FR5, AC5

Add `screenOptions` at the `<Stack.Navigator>` level (Home keeps its `options={{ headerShown: false }}` — the themed header does not affect it because it is hidden):

```tsx
import { colors, fonts } from '@/theme/tokens';
// ...
<Stack.Navigator
  initialRouteName="Home"
  screenOptions={{
    headerStyle: { backgroundColor: colors.surface },
    headerTintColor: colors.fg,               // title + back arrow
    headerTitleStyle: { fontFamily: fonts.mono },   // WITHOUT fontWeight (§0.3)
  }}
>
  <Stack.Screen name="Home" component={HomeScreen} options={{ headerShown: false }} />
  <Stack.Screen name="Dashboard" component={DashboardScreen} options={({ route }) => ({ title: route.params.sensor.name })} />
  <Stack.Screen name="Devices" component={DevicesScreen} options={{ title: 'Dispositivos' }} />
  <Stack.Screen name="Diagnostic" component={DiagnosticProbeScreen} options={{ title: 'Diagnóstico BLE' }} />
</Stack.Navigator>
```

**Nothing else changes** (screen names, components, titles, the Dashboard `options` function — everything is kept verbatim).

---

## 6. Test contract (Tests) — exact testIDs, texts and assertions

Color assertion idiom: `expect(node).toHaveStyle({ color: colors.X })` / `{ backgroundColor: colors.X }` importing `import { colors, fonts } from '@/theme/tokens'` in each test. The tests are **additive**: the existing cases of each suite are kept intact (none asserts color today → no collision).

### 6.1 `DevicesScreen.test.tsx` (ADD AC1 cases) — existing mock pattern (store + `ble_scanner` + `device_api`, see file)
- `getByText('Escanear dispositivos')` → `toHaveStyle({ color: colors.accent })`.
- `getByTestId('scan-button')` → `toHaveStyle({ backgroundColor: colors.accentDim })`.
- Seed `useDeviceStore.setState({ devices: [{ id:'device-1', address:'device-1', name:'Vgate iCar Pro', rssi:-45 }] })`:
  - `getByText('Vgate iCar Pro')` → `toHaveStyle({ color: colors.fg })`.
  - `getByText('-45 dBm')` → `toHaveStyle({ color: colors.muted })`.
  - `getByTestId('device-row-device-1')` → `toHaveStyle({ backgroundColor: colors.surface2 })` (not selected).
- Selected row: additionally `selectedDevice: {...device-1}` → `getByTestId('device-row-device-1')` `toHaveStyle({ backgroundColor: colors.accentDim })`; and `getByText('Desconectado')` (status of the selected device) `toHaveStyle({ color: colors.accent })`.
- Empty state (store `devices: []`): `getByText('Ningún dispositivo encontrado todavía.')` → `toHaveStyle({ color: colors.muted })`.
- Error: reproduce the existing case `mockConnect.mockRejectedValue(new Error('Connection timeout'))` + press row → `getByText('Connection timeout')` `toHaveStyle({ color: colors.danger })`.

### 6.2 `DashboardScreen.test.tsx` (ADD AC2 cases) — reuses existing fake timers + mocks
- Success (`mockGetSensorReading.mockResolvedValue(baseReading)`, `advanceTimersByTime(600)`):
  - `getByTestId('dashboard-title')` → `toHaveStyle({ color: colors.fg })`.
  - `getByText('Estado: OK')` → `toHaveStyle({ color: colors.muted })` (the status node; the combined text 'Estado: OK' makes it reachable).
- Failure → reconnect appears (existing AC7 pattern, `mockRejectedValue`):
  - `getByTestId('reconnect-button')` → `toHaveStyle({ backgroundColor: colors.accentDim })`.
  - `getByText('Reconectar')` → `toHaveStyle({ color: colors.accent })`.

### 6.3 `DiagnosticProbeScreen.test.tsx` (ADD AC3 cases) — existing `vgate_stack` mocks
- Without `selectedDevice` (empty address → button disabled):
  - `getByText('Diagnóstico BLE (RF7)')` → `toHaveStyle({ color: colors.fg })`.
  - `getByText('Dirección BLE (MAC)')` (label) → `toHaveStyle({ color: colors.muted })`.
  - `getByPlaceholderText('AA:BB:CC:DD:EE:FF')` → `toHaveStyle({ borderColor: colors.borderStrong, color: colors.fg })`.
  - `getByTestId('probe-button')` → `toHaveStyle({ backgroundColor: colors.surface2 })` (disabled).
  - `getByText('Leer IDE00193')` → `toHaveStyle({ color: colors.accent })`.
- With `selectedDevice` + `mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x18]))` + press (reuses the existing success case):
  - `getByTestId('probe-button')` → `toHaveStyle({ backgroundColor: colors.accentDim })` (enabled).
  - `getByTestId('probe-result')` → `toHaveStyle({ backgroundColor: colors.successDim })`.
  - `getByText('Resultado')` → `toHaveStyle({ color: colors.success })`.
  - `getByTestId('probe-result-value')` → `toHaveStyle({ color: colors.fg })`.
  - `getByTestId('probe-result-raw')` → `toHaveStyle({ color: colors.muted })`.
- Error (`mockConnect.mockRejectedValue(...)`, existing pattern): `getByTestId('probe-error')` → `toHaveStyle({ color: colors.danger })`.

### 6.4 `AlertBanner.test.tsx` (**NEW** — AC4) — requires no mocks
```tsx
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { colors } from '@/theme/tokens';
import { AlertBanner } from './AlertBanner';
```
- `severity="Warning"`: `render(<AlertBanner visible message="x" severity="Warning" />)` → `getByTestId('alert-banner')` `toHaveStyle({ backgroundColor: colors.warn })`.
- `severity="Error"`: → `toHaveStyle({ backgroundColor: colors.danger })`.
- default (omit `severity`): → `toHaveStyle({ backgroundColor: colors.danger })`.
- `visible={false}`: `queryByTestId('alert-banner')` === `null`.
- (optional) text: `getByText('x')` → `toHaveStyle({ color: colors.bg })`.

### 6.5 `RootNavigator.test.tsx` (**NEW** — AC5) — module-level verification (React Navigation is not testable by testID)
Mock of `createNativeStackNavigator` that captures the props passed to `Navigator`/`Screen`:
```tsx
import React from 'react';
import { render } from '@testing-library/react-native';
import { colors, fonts } from '@/theme/tokens';

let navProps: any;
const screens: Record<string, any> = {};
jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: () => ({
    Navigator: (props: any) => { navProps = props; return <>{props.children}</>; },
    Screen: (props: any) => { screens[props.name] = props; return null; },
  }),
}));
// (optional) mock the 4 screen modules to () => null to isolate the tree:
// jest.mock('@/screens/HomeScreen', () => ({ HomeScreen: () => null })); ...same for the other 3.

import { RootNavigator } from './RootNavigator';

it('themes the native header (AC5)', () => {
  render(<RootNavigator />);
  expect(navProps.screenOptions.headerStyle.backgroundColor).toBe(colors.surface);
  expect(navProps.screenOptions.headerTintColor).toBe(colors.fg);
  expect(navProps.screenOptions.headerTitleStyle.fontFamily).toBe(fonts.mono);
});
it('Home keeps the header hidden', () => {
  render(<RootNavigator />);
  expect(screens.Home.options.headerShown).toBe(false);
});
```
Note: since the `Screen` mock returns `null`, the real screen components are not rendered (they are only imported at module level, already covered by other tests). The optional mock of the screen modules avoids evaluating their trees; recommended but not essential.

---

## 7. File-by-file plan (disjoint)

| File | Action | Owner |
|---|---|---|
| `packages/mobile/src/screens/DevicesScreen.tsx` | MODIFIED — §1 (+testIDs `scan-button`, `device-row-*`) | Dev |
| `packages/mobile/src/screens/DashboardScreen.tsx` | MODIFIED — §2 (only its `StyleSheet` + ScrollView bg) | Dev |
| `packages/mobile/src/screens/DiagnosticProbeScreen.tsx` | MODIFIED — §3 (+testID `probe-button`, +`placeholderTextColor`) | Dev |
| `packages/mobile/src/components/AlertBanner.tsx` | MODIFIED — §4 | Dev |
| `packages/mobile/src/navigation/RootNavigator.tsx` | MODIFIED — §5 (`screenOptions`) | Dev |
| `packages/mobile/src/screens/DevicesScreen.test.tsx` | ADD AC1 cases (§6.1) | Tests |
| `packages/mobile/src/screens/DashboardScreen.test.tsx` | ADD AC2 cases (§6.2) | Tests |
| `packages/mobile/src/screens/DiagnosticProbeScreen.test.tsx` | ADD AC3 cases (§6.3) | Tests |
| `packages/mobile/src/components/AlertBanner.test.tsx` | **NEW** — AC4 (§6.4) | Tests |
| `packages/mobile/src/navigation/RootNavigator.test.tsx` | **NEW** — AC5 (§6.5) | Tests |
| **`theme/tokens.ts`, `Gauge/LineChart/BooleanIndicator`, rest of `*.test.*`** | **UNTOUCHED** (AC6: 161 tests stay green) | — |

No circular import: the 5 sources import only from `@/theme/tokens` + libs already in use; single directionality. Tests and Dev share no file.

---

## 8. Risks + mitigation
1. **Pressable nodes not reachable by text (AC1/AC3)** → minimal `testID`s are added (`scan-button`, `device-row-*`, `probe-button`); without them AC1/AC3 could not assert the background of buttons/rows.
2. **Dark Dashboard background vs 0026 widgets (§0.2)** → accepted transient; alternative of deferring the background documented.
3. **`headerTitleStyle.fontFamily` without effect if the font does not load (§0.3)** → `App.tsx` already loads `fonts.mono`; silent degradation to the system font if it failed (does not break). Do NOT combine with `fontWeight`.
4. **Text contrast in banner/card (§0.1)** → dark text (`colors.bg`) in the banner; in the result card, `fg`/`success`/`muted` over translucent `successDim` (faint green over `bg`), all legible; manual AC7 confirms.
5. **Suite regression** → style-only changes + testIDs; no existing test asserts color or depends on the new testIDs. The new cases are additive.
