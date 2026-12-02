# Architecture Contract — SPEC 0035: Generic per-sensor Dashboard (RF5 deferred from 0034)

**Architect**: orchestrator (Opus 4.8), full context-pack loaded 2026-07-28.
**Reused base (DO NOT redo)**: `readCode`/`readCodeByRef` (0033, `services/sensor_reader.ts`), `getDisplayMeta`/`ResolvedDisplayMeta`/`VizKind` (0034, `lib/sensor_display_catalog.ts`), `SensorReadingResponseDTO.rawHex` (0033, `shared/dto.ts`).

---

## §0. Call-site grep (rule §35/§36/§44 — mandatory)

Touched symbols and ALL their consumers in `src/`:

1. **`RootStackParamList['Dashboard']`** (route param, `navigation/types.ts:12`). Runtime consumers of the `sensor` param:
   - `navigation/RootNavigator.tsx:36` — `options={({route}) => ({title: route.params.sensor.name})}`. **MODIFIED** (uses `ref` + `getDisplayMeta`).
   - **NO** `navigation.navigate('Dashboard', …)` exists at runtime today (Dashboard was left without an entry point after the Home redesign 0025). RF4 ADDS two.
   - `navigation/RootNavigator.test.tsx` — mocks `Screen`, captures `options` but **NEVER invokes** Dashboard's `options` function (it only reads `screens.Home.options.headerShown`). => **NOT broken** by the type/function change. Do not touch.
2. **`DashboardScreen` props** — consumers:
   - `screens/DashboardScreen.test.tsx` — mounts with `<DashboardScreen />` and `<DashboardScreen sensor={SENSOR_CATALOG[1|2]} />` (direct prop, NOT route). **UPDATED** (RF5, table §6).
   - `navigation/RootNavigator.tsx:35` — `component={DashboardScreen}`. No type changes needed (optional props).
3. **`readSensor`** (the test's current mock) -> the screen now calls **`readCodeByRef`**. The test must mock `readCodeByRef` (§6). `readSensor`/`readCode` are NOT modified.
4. **`TelemetryWidgetCard` / `TelemetryWidgetGrid`** — an optional `onOpen` prop is ADDED (additive, backward compat). Consumers:
   - `HomeScreen.tsx` (grid) — wires `onOpen` -> navigation (RF4).
   - `TelemetryAdvancedScreen.tsx` (card per row `adv-viz-${ref}`) — wires `onOpen` -> navigation (RF4).
   - `components/TelemetryWidgetCard.test.tsx` and `components/TelemetryWidgetGrid.test.tsx` (if they exist) — `onOpen` is optional => existing tests without `onOpen` stay green. Add 1 new case each (§6).

**Concurrency/mutex (§44)**: the screen reads EXCLUSIVELY via `readCodeByRef` (which routes to `readCode`/`readSensor`, both inside the `enqueueTransportOp` mutex of 0033). It NEVER touches `session.connector`/`session.handler` directly. No new transport path.

---

## §1. Central design decision — reconciliation CA2 (identical render) x RF2 (branch by vizKind)

**Real tension**: the VAG entry `IDE00201` has `vizKind: 'line'` in the catalog, but the CURRENT Dashboard renders it with a **Gauge** (because today it branches on `sensor.kind === 'BITFIELD'`, and LINEAR -> `LinearView` which always paints Gauge). The existing test asserts `getByTestId('gauge')` for it. A three-form branch in the style of `TelemetryWidgetCard` (line -> LineChart without gauge) would remove its gauge and **break CA2** ("EXACTLY as today").

**Decision (COMMIT)**: the Dashboard is the **DETAIL view** and shows the SUPERSET. It branches **boolean vs. numeric**, NOT in three:
- `meta.vizKind === 'boolean'` -> **`BitfieldView`** (BooleanIndicator + value). Identical to today.
- `meta.vizKind === 'gauge' | 'line'` (numeric) -> **`LinearView`** (Gauge + value + status + AlertBanner + history LineChart). Identical to today.
- `meta === undefined` (RF3, raw) -> **`RawView`** (hex payload, no chart, no crash).

**Justification**: (1) CA2 is a hard AC and is satisfied verbatim — every numeric VAG entry (IDE00193 gauge, IDE00201 line) renders gauge+chart as today; IDE00202 boolean renders the same. (2) CA1 (PID:0C, gauge) falls into `LinearView`. (3) RF2 "the three vizKinds … same heuristic": the heuristic is applied when RESOLVING meta via `getDisplayMeta` (the vizKind exists and governs gaugeMax/labels); the detail groups line+gauge as "numeric with gauge+chart" on purpose — it is a detail screen, it shows the union, not the compact form of the card. Divergence from `TelemetryWidgetCard` is documented and deliberate. If the user prefers three distinct forms in detail, it is a post-CA5 product change.

**Gauge min/max in detail**: use `meta.min ?? 0` / `meta.max ?? 0` (identical to today: today it uses `sensor.min`/`sensor.max`, e.g. IDE00193 = 5/16). Do **NOT** use `meta.gaugeMax` in the detail (that belongs to the compact card) -> preserves CA2 exactly. `classifyByRange(value, meta.min??0, meta.max??0)` for the status, as today.

---

## §2. `navigation/types.ts` (MODIFIED)

```ts
// Full migration (there is no runtime call-site with `sensor`): the Dashboard param
// becomes a canonical/legacy ref (string) — the same key as getDisplayMeta/readCodeByRef.
Dashboard: { ref: string };
```
- Remove the `import type { SensorCatalogEntry }` if it ends up unused (verify: `HomeScreenProps` etc. do not use it -> it can be removed). `DashboardScreenProps` signature unchanged (derived from `RootStackParamList`).

## §3. `navigation/RootNavigator.tsx` (MODIFIED)

- `import { getDisplayMeta } from '@/lib/sensor_display_catalog';`
- Dashboard option:
```ts
options={({ route }) => ({ title: getDisplayMeta(route.params?.ref ?? '')?.name ?? 'Detalle' })}
```
  (raw ref without meta -> title `'Detalle'` (Detail).)

## §4. `screens/DashboardScreen.tsx` (REWRITTEN, keeping LinearView/BitfieldView)

### Props signature
```ts
type Props = Partial<DashboardScreenProps> & {
  sensor?: SensorCatalogEntry;   // legacy: direct prop (0008 tests); ref = sensor.did
  sensorRef?: string;            // direct ref override (new tests/embedding). Do NOT name it 'ref' (reserved by React).
};
```

### Ref resolution (EXACT order)
```ts
const ref: string =
  props.sensor?.did              // legacy VAG ('IDE00201') -> readCodeByRef routes to readSensor (exact CA2)
  ?? props.sensorRef             // direct override ('PID:0C' | 'DID:0093' | 'IDE00193')
  ?? props.route?.params?.ref    // real navigation
  ?? DEFAULT_SENSOR.did;         // 'IDE00193' -> bare <DashboardScreen/> == 0006 (backward compat)
const meta = getDisplayMeta(ref); // ResolvedDisplayMeta | undefined
```

### Reading (0033 mutex)
- Replace `readSensor(sensor.did)` with **`readCodeByRef(ref)`** (import from `@/services/sensor_reader`).
- Rest of the cycle identical: `useAutoRefresh(refresh, 500, true)`, `useSensorHistory()` (persist + initialHistory seed), `pushReading`, `setConnected(false)` in catch, `ReconnectButton` on `!connected`.

### Render
```
title testID="dashboard-title" = meta?.name ?? ref
if meta === undefined:            <RawView reading={reading} refLabel={ref} />
else if meta.vizKind==='boolean': <BitfieldView reading={reading} sensor={metaAsSensor} />
else:                             <LinearView reading={reading} history={history} sensor={metaAsSensor} />
{!connected && <ReconnectButton onPress={refresh} />}
```
- `LinearView`/`BitfieldView` TODAY type `sensor: SensorCatalogEntry` and use `.min .max .unit .name .kind`. `ResolvedDisplayMeta extends SensorCatalogEntry` (includes did/name/unit/kind/min/max) => **`meta` is directly assignable** to those props without an adapter. Pass `sensor={meta}`.
- `LinearView`/`BitfieldView` internals: **no body changes** (they keep using `sensor.min/max/unit/name`). Only the selector changes (it was `sensor.kind==='BITFIELD'`, now `meta.vizKind==='boolean'` — equivalent: getDisplayMeta sets kind='BITFIELD' iff decode BITFIELD iff vizKind 'boolean').

### `RawView` (NEW, RF3) — minimal detail screen for an unidentified code
```tsx
function RawView({ reading, refLabel }: { reading: SensorReadingResponseDTO | null; refLabel: string }) {
  return (
    <>
      <Text testID="raw-ref" style={styles.status}>Código sin identificar: {refLabel}</Text>
      {reading?.rawHex
        ? <Text testID="raw-payload" style={styles.reading}>{reading.rawHex}</Text>
        : <Text testID="raw-empty" style={styles.reading}>Sin lectura</Text>}
    </>
  );
}
```
- No Gauge, no LineChart, no classifyByRange (there is no numeric value). Does not crash with `reading` null or with `rawHex` absent.

## §5. RF4 — entry points (additive)

### `components/TelemetryWidgetCard.tsx` (MODIFIED — additive)
- Add to props: `onOpen?: () => void;`
- Wrap **the body** (`<WidgetBody/>`) in a `Pressable` with `testID={`${testID}-open`}` `accessibilityRole="button"` `onPress={onOpen}` **only if `onOpen`** (otherwise current render). The header's `-unpin` button stays OUTSIDE that Pressable (header separate from body) -> taps do not collide.

### `components/TelemetryWidgetGrid.tsx` (MODIFIED — additive)
- Add to props: `onOpen?: (did: string) => void;`
- Pass to each `TelemetryWidgetCard`: `onOpen={onOpen ? () => onOpen(did) : undefined}`.

### `screens/HomeScreen.tsx` (MODIFIED — RF4)
- In `<TelemetryWidgetGrid … />` add `onOpen={(ref) => navigation?.navigate('Dashboard', { ref })}`.

### `screens/TelemetryAdvancedScreen.tsx` (MODIFIED — RF4)
- Signature: `_props?: Partial<TelemetryAdvancedScreenProps>` already exists. Use `_props?.navigation`.
- In the identified row, pass `onOpen` to the card:
  `<TelemetryWidgetCard testID={`adv-viz-${ref}`} meta={meta} reading={…} history={…} onOpen={() => _props?.navigation?.navigate('Dashboard', { ref })} />`
- The "Ampliar" (Expand) button (modal, line only) and the pin ones are kept intact.

## §6. Tests — test-by-test table (RF5, rules §35/§36/§45)

### `screens/DashboardScreen.test.tsx` (UPDATED)
Cross-cutting change: mock **`readCodeByRef`** instead of `readSensor`:
```ts
const mockRead = jest.fn();
jest.mock('@/services/sensor_reader', () => ({
  readCodeByRef: (...a: unknown[]) => mockRead(...a),
  readSensor: (...a: unknown[]) => mockRead(...a), // in case any remnant references it
  NoActiveSessionError: class extends Error {}
}));
```
| Test (intent kept) | How it ends up |
|---|---|
| mounts without crashing | `<DashboardScreen/>` (default IDE00193). Same. |
| shows value after first refresh (CA1) | `mockRead.mockResolvedValue(baseReading)`; assert `sensor-value`. Same. |
| alert on out-of-range (CA4) | `value:30, withinRange:false`; assert `alert-banner`. Same (IDE00193 gauge->LinearView). |
| reconnect on fetch failure (CA7) | `mockRead.mockRejectedValue(...)`; assert `reconnect-button`. Same. |
| persists reading (0007 CA1) | assert `mockPersist` called with reading. Same. |
| **IDE00201 LINEAR without error (0008 CA3/CA4)** | `<DashboardScreen sensor={SENSOR_CATALOG[1]} />`; assert title `'Corriente N280 Compresor'`, `getByTestId('gauge')` truthy, `alert-banner` null. **MUST keep showing the gauge** (validation of the §1 decision: line-vizKind -> LinearView -> gauge). |
| **IDE00202 BITFIELD (0008 CA5)** | `<DashboardScreen sensor={SENSOR_CATALOG[2]} />`; assert `boolean-indicator`, `gauge` null. Same. |
| theming title/status (0027 CA2) | same (default). `getByText('Estado: OK')` still exists in LinearView. |
| theming reconnect (0027 CA2) | same. |
| **NEW — PID:0C detail (CA1)** | `render(<DashboardScreen sensorRef="PID:0C" />)`; `mockRead.mockResolvedValue({did:'PID:0C',value:1726,unit:'rpm',withinRange:true,range:[0,16383.75]})`; assert title `'Régimen motor'`, unit rpm in `sensor-value` (`1726 rpm`), `getByTestId('gauge')`. The meta oracle (name/unit/gauge) = real catalog `getDisplayMeta('PID:0C')`, NOT mocked. |
| **NEW — unidentified raw ref (CA3)** | `render(<DashboardScreen sensorRef="PID:FE" />)` (PID not in the catalog -> meta undefined); `mockRead.mockResolvedValue({did:'PID:FE',value:2,unit:'',withinRange:true,range:[0,0],rawHex:'1AF8'})`; assert `raw-payload` = `'1AF8'`, `queryByTestId('gauge')` null, no throw. |

> §45 note: `SENSOR_CATALOG[1]`/`[2]` must remain IDE00201/IDE00202 respectively (dependency on literal VALUE, not just shape). Verify `SENSOR_CATALOG[1].did==='IDE00201'` is still true before using them as an oracle. `PID:FE` must NOT exist in the 0032 catalog (verify `getDisplayMeta('PID:FE')===undefined`).

### `components/TelemetryWidgetCard.test.tsx` (if it exists: +1 case; if not: create a minimal one)
- New case: with an `onOpen` mock, `fireEvent.press(getByTestId('<testID>-open'))` -> `onOpen` called 1 time. Without `onOpen`, there is no `-open` (previous tests without onOpen stay green).

### `components/TelemetryWidgetGrid.test.tsx` (if it exists: +1 case)
- With an `onOpen` mock, press of a card's `-open` -> `onOpen` called with the correct `did`.

### `screens/HomeScreen.test.tsx` / `TelemetryAdvancedScreen.test.tsx`
- Only add an assertion if they already mount with a `navigation` mock: press of the card's `-open` navigates to `'Dashboard'` with `{ ref }`. If today they mount without navigation, leave as is (backward compat) — the wiring is covered in Card/Grid.

## §7. NFRs and limits
- Zero new deps, zero native, Revlink shell intact. Presentation + hooks only.
- Do not touch `LinearView`/`BitfieldView` internals except the `sensor` type (already compatible by inheritance). Do not touch `readCode`/`readSensor`/`getDisplayMeta`/mutex.
- New styles (`RawView`) reuse existing `styles.status`/`styles.reading` -> no new tokens.

## §8. CA -> evidence
- CA1 -> PID:0C detail test (name/unit/gauge from the real catalog + mock reading).
- CA2 -> IDE00201/IDE00202 tests kept (identical gauge/boolean) + theming.
- CA3 -> raw ref test (`PID:FE`) without crash, hex payload.
- CA4 -> `jest --silent` green in mobile + `tsc --noEmit` clean.
- CA5 -> **user manual** (device): widget tap opens the Revlink detail without overflows. Do NOT mark `[x]` without that verification (§32).
