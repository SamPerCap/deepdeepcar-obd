# CONTRACT SPEC 0031 — Orientation unlock + hero wireframe parity

**Architect Agent — 2026-07-22.** Exact contract for Tests and Dev in parallel (disjoint files: Tests touches ONLY `VehicleInfoCard.test.tsx`; Dev touches ONLY `app.json` and `VehicleInfoCard.tsx`). Tests writes against THIS contract, not against green code; Dev implements EXACTLY this shape.

---

## 1. Summary

Two pure presentation changes, zero logic, zero new dependencies (Expo ^49 / RN ^0.72):

1. **FR1** — `packages/mobile/app.json`: `"orientation": "portrait"` → `"orientation": "default"` (Android follows the system sensor).
2. **FR3/FR4** — `packages/mobile/src/components/VehicleInfoCard.tsx`: the wireframe silhouette goes from a separate 140px box (`resizeMode="contain"`, opacity 1.0, before the text) to an **absolute full-bleed background layer** that reproduces the web's `.hero-silhouette` (`app.css:163-178`): cover, `opacity: 0.65`, `transform: [{ scaleX: -1.6 }, { scaleY: 1.6 }]` (mirror + scale), `pointerEvents="none"`, rendered BEFORE the badge/name/meta in the JSX (child order = paint order in RN). In addition, to reproduce the **composition** of the web `.hero-widget` (`app.css:154-162`: `min-height: 260; overflow: hidden; justify-content: flex-end` with an absolute `.hero-badge` at the top-left, `app.css:179-181`), the card gains `minHeight: 260`, `overflow: 'hidden'`, `justifyContent: 'flex-end'` and the badge is anchored absolutely at the top-left — without this, once the 140px box is removed the card would collapse to the height of the text and the silhouette would have no canvas, failing the visual comparison of AC3.

**All existing testIDs are preserved** (FR4): `vehicle-info-card`, `vehicle-wireframe-container`, `vehicle-wireframe-image`, `vehicle-link-badge`, `vehicle-link-badge-dot`, `vehicle-link-badge-label`, `vehicle-name`, `vehicle-platform`.

Fidelity not achievable in RN 0.72 without dependencies (already assumed by the SPEC, FR3 note): `object-position: 56% 50%` and `transform-origin: 51.5% 50%` have no equivalent — `resizeMode="cover"` centers at 50%/50% and RN's transform origin is the center. Accepted approximation; it is re-evaluated after AC3 if a `translateX` is needed in a later cycle.

---

## 2. Exact diff of `packages/mobile/app.json`

A single line (line 6):

```diff
     "version": "0.1.0",
-    "orientation": "portrait",
+    "orientation": "default",
     "userInterfaceStyle": "automatic",
```

Nothing else changes in this file.

---

## 3. Complete final JSX of `VehicleInfoCard.tsx`

Complete file exactly as it must end up (imports, props, exported constants `HERO_BADGE_LABELS`/`HERO_BADGE_COLORS` and `MetaChip` **unchanged** — only the component body, its docstring and `styles` change):

```tsx
import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import type { ConnectionStatus } from '@/store/device_store';
import { colors, spacing, radii, fonts } from '@/theme/tokens';

const WIREFRAME_IMAGE = require('../../assets/images/seat-ibiza-6f-wireframe.png');

export interface VehicleInfoCardProps {
  /** Vehicle make + model, e.g. 'Seat Ibiza 6F'. */
  vehicle: string;
  /** Platform code, e.g. 'MQB A0'. */
  platform: string;
  /** Live connection status from the device store. */
  connectionStatus: ConnectionStatus;
}

/** Labels of the hero link badge (ported from topnav.js HERO_BADGE_LABELS). */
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

/** Meta chip (label + value) reused in the hero's meta row. */
function MetaChip({ label, value, valueTestID }: { label: string; value: string; valueTestID?: string }): React.JSX.Element {
  return (
    <View style={styles.chip}>
      <Text style={styles.chipLabel}>{label}</Text>
      <Text testID={valueTestID} style={styles.chipValue}>
        {value}
      </Text>
    </View>
  );
}

/**
 * Vehicle hero with web composition parity (SPEC 0031, ports
 * `.hero-widget`/`.hero-silhouette` from app.css:154-178): the wireframe
 * silhouette is an absolute full-bleed background layer (cover, opacity 0.65,
 * mirror+scale -1.6/1.6, pointerEvents none) painted BEFORE the badge, name
 * and meta chips (child order = paint order). Replaces the 140px image
 * box of SPEC 0025. Pure presentation.
 */
export function VehicleInfoCard({ vehicle, platform, connectionStatus }: VehicleInfoCardProps): React.JSX.Element {
  return (
    <View testID="vehicle-info-card" style={styles.card}>
      <View testID="vehicle-wireframe-container" style={styles.wireframeContainer} pointerEvents="none">
        <Image
          testID="vehicle-wireframe-image"
          source={WIREFRAME_IMAGE}
          style={styles.wireframeImage}
          resizeMode="cover"
        />
      </View>
      <View testID="vehicle-link-badge" style={styles.badge}>
        <View
          testID="vehicle-link-badge-dot"
          style={[styles.badgeDot, { backgroundColor: HERO_BADGE_COLORS[connectionStatus] }]}
        />
        <Text testID="vehicle-link-badge-label" style={[styles.badgeLabel, { color: HERO_BADGE_COLORS[connectionStatus] }]}>
          {HERO_BADGE_LABELS[connectionStatus]}
        </Text>
      </View>
      <Text style={styles.eyebrow}>VEHÍCULO</Text>
      <Text testID="vehicle-name" style={styles.vehicle}>
        {vehicle}
      </Text>
      <View style={styles.metaRow}>
        <MetaChip label="Plataforma" value={platform} valueTestID="vehicle-platform" />
        <MetaChip label="VIN" value="—" />
        <MetaChip label="Matrícula" value="—" />
      </View>
    </View>
  );
}
```

**Normative points of the JSX (Dev does not deviate from this):**
- EXACT order of children of `vehicle-info-card`: `[0]` wireframe-container, `[1]` link-badge, `[2]` eyebrow (Text without testID), `[3]` vehicle-name, `[4]` metaRow (View without testID).
- `pointerEvents="none"` goes as a **prop** of the container View (not inside the style — the style variant exists but the prop is the canonical and stable form in RN 0.72, and it is what the tests assert).
- `resizeMode="cover"` goes as a **prop** of the Image (just as `"contain"` does today), not in the style.
- `opacity` and `transform` go in the **Image's style** (`styles.wireframeImage`), not in the container.
- The transform array is literal and in this order: `[{ scaleX: -1.6 }, { scaleY: 1.6 }]`.

---

## 4. Complete final StyleSheet

```tsx
const styles = StyleSheet.create({
  card: {
    position: 'relative',
    width: '100%',
    minHeight: 260,
    justifyContent: 'flex-end',
    padding: spacing.xl,
    borderRadius: radii.md,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    overflow: 'hidden',
  },
  badge: {
    position: 'absolute',
    top: spacing.xl,
    left: spacing.xl,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surface2,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  badgeDot: {
    width: 6,
    height: 6,
    borderRadius: radii.pill,
  },
  badgeLabel: {
    fontFamily: fonts.mono,
    fontSize: 11,
  },
  wireframeContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  wireframeImage: {
    width: '100%',
    height: '100%',
    opacity: 0.65,
    transform: [{ scaleX: -1.6 }, { scaleY: 1.6 }],
  },
  eyebrow: {
    fontFamily: fonts.mono,
    color: colors.accent,
    fontSize: 11,
    letterSpacing: 1.5,
  },
  vehicle: {
    fontFamily: fonts.displayBold,
    color: colors.fg,
    fontSize: 24,
    marginTop: spacing.xs,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  chip: {
    backgroundColor: colors.surface2,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  chipLabel: {
    color: colors.muted,
    fontSize: 10,
  },
  chipValue: {
    color: colors.fg,
    fontFamily: fonts.mono,
    fontSize: 14,
    marginTop: 2,
  },
});
```

**Style diff with respect to the current one (justification, web mapping):**

| Style | Before | After | Web reference |
|---|---|---|---|
| `card` | no minHeight/overflow/justify | `+ position:'relative'`, `+ minHeight: 260`, `+ justifyContent: 'flex-end'`, `+ overflow: 'hidden'` | `.hero-widget` (`app.css:154-162`): `position:relative; overflow:hidden; min-height:260px; justify-content:flex-end` |
| `badge` | `alignSelf:'flex-start'`, `marginBottom: spacing.md` | `- alignSelf`, `- marginBottom`, `+ position:'absolute'`, `+ top: spacing.xl` (20), `+ left: spacing.xl` (20) | `.hero-badge` (`app.css:179-181`): `position:absolute; top:22px; left:32px` (aligned with the card padding, here `spacing.xl`) |
| `wireframeContainer` | `width:'100%', height:140, borderRadius: radii.md, overflow:'hidden', backgroundColor: colors.surface2` | `position:'absolute', top:0, left:0, right:0, bottom:0` (RN equivalent of `inset:0`; its own height, borderRadius, overflow and backgroundColor **disappear** — the clipping is done by the card) | `.hero-silhouette`: `position:absolute; inset:0` |
| `wireframeImage` | `width:'100%', height:'100%'` | `+ opacity: 0.65`, `+ transform: [{ scaleX: -1.6 }, { scaleY: 1.6 }]` | `.hero-silhouette`: `opacity:0.65; transform:scale(-1.6, 1.6)` |
| `eyebrow` | `marginTop: spacing.md` | `- marginTop` (it existed to separate from the image box, which is no longer in the flow) | — |
| Rest (`badgeDot`, `badgeLabel`, `vehicle`, `metaRow`, `chip*`) | — | **unchanged** | — |

RN note: `position: 'relative'` is already the default of View in RN — it is declared explicitly for readability and because the SPEC (FR3) asks for it literally; it does not change behavior.

---

## 5. Changes in `VehicleInfoCard.test.tsx`

### 5.1 Tests to DELETE: **none**

### 5.2 Tests to MODIFY: **none**

Verified by reading the complete file (77 lines): **no existing assertion depends on the 140 height, on `resizeMode="contain"`, on the container's `backgroundColor` or on the old child order** — the premise of FR4 ("update only the assertions that depend on values that disappear") is met with an empty set. The 6 current `it` survive as they are:

1. `does not render any hardcoded color from the old scaffold palette` — stays green (the new styles introduce no `#fff`/`#e0e4ea`/`#1a1a1a`/`#666`).
2. `still shows the vehicle and platform as their own text nodes` — testIDs/texts intact.
3. `mounts the wireframe image in place of the old 3D viewer` — `vehicle-wireframe-container`/`-image` are preserved.
4. `no longer renders the old "Estado: <status>" text` — intact.
5. `it.each` badge label — intact.
6. `it.each` badge dot color — intact.

Only non-assertion tweak allowed to Tests: add to the file's header docstring a line mentioning SPEC 0031 (hero parity + background layer).

### 5.3 NEW tests to ADD

Additional imports needed in the test file: `import { StyleSheet } from 'react-native';` (only used by test 6). The rest uses the `toHaveStyle` matcher from `@testing-library/react-native/extend-expect` (already imported), which flattens style arrays by itself.

New block at the end of the file:

```tsx
describe('VehicleInfoCard (SPEC 0031 — hero wireframe parity)', () => {
```

With exactly these 9 tests (`it` name and normative assertions):

1. `it('renders the wireframe container as an absolute full-bleed background layer')`
   ```tsx
   render(<VehicleInfoCard vehicle="Seat Ibiza 6F" platform="MQB A0" connectionStatus="disconnected" />);
   expect(screen.getByTestId('vehicle-wireframe-container')).toHaveStyle({
     position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
   });
   ```
2. `it('renders the wireframe image with resizeMode="cover"')`
   ```tsx
   expect(screen.getByTestId('vehicle-wireframe-image').props.resizeMode).toBe('cover');
   ```
3. `it('renders the wireframe image at opacity 0.65')`
   ```tsx
   expect(screen.getByTestId('vehicle-wireframe-image')).toHaveStyle({ opacity: 0.65 });
   ```
4. `it('mirrors and scales the wireframe image with the exact web transform')`
   ```tsx
   expect(screen.getByTestId('vehicle-wireframe-image')).toHaveStyle({
     transform: [{ scaleX: -1.6 }, { scaleY: 1.6 }],
   });
   ```
5. `it('makes the wireframe layer transparent to touches (pointerEvents="none")')`
   ```tsx
   expect(screen.getByTestId('vehicle-wireframe-container').props.pointerEvents).toBe('none');
   ```
6. `it('no longer reserves a fixed 140px surface2 box for the wireframe')`
   ```tsx
   const flat = StyleSheet.flatten(screen.getByTestId('vehicle-wireframe-container').props.style);
   expect(flat.height).toBeUndefined();
   expect(flat.backgroundColor).toBeUndefined();
   ```
   (`toHaveStyle` does NOT work here — asserting absence requires flattening with `StyleSheet.flatten`)
7. `it('paints badge, name and meta after (above) the wireframe layer in child order')`
   ```tsx
   const card = screen.getByTestId('vehicle-info-card');
   const ids = card.children.map((c) => (typeof c === 'string' ? undefined : c.props.testID));
   expect(ids[0]).toBe('vehicle-wireframe-container');
   expect(ids.indexOf('vehicle-link-badge')).toBeGreaterThan(0);
   expect(ids.indexOf('vehicle-name')).toBeGreaterThan(ids.indexOf('vehicle-link-badge'));
   ```
8. `it('keeps the web hero composition on the card (min-height 260, clipped, content at the bottom)')`
   ```tsx
   expect(screen.getByTestId('vehicle-info-card')).toHaveStyle({
     minHeight: 260, overflow: 'hidden', justifyContent: 'flex-end',
   });
   ```
9. `it('pins the link badge to the top-left like the web hero badge')`
   ```tsx
   expect(screen.getByTestId('vehicle-link-badge')).toHaveStyle({
     position: 'absolute', top: 20, left: 20,
   });
   ```
   (20 = `spacing.xl`; literals are asserted so as not to couple the test to the tokens)

Each test renders with `connectionStatus="disconnected"` unless otherwise indicated (the state is irrelevant for these 9 — any fixed value works, it is normalized to `"disconnected"`).

Expected result of the file: 15 `it` blocks (6 preserved + 9 new), 19 executions counting the two `it.each` of 3 states.

---

## 6. Impact on pre-existing tests in OTHER files

**None breaks.** Grep evidence (2026-07-22, over all of `packages/mobile/src`):

- Grep `VehicleInfoCard` → only consumers outside the component/test itself:
  - `src/screens/HomeScreen.tsx:5,61` — import + render with props. The props interface does NOT change → no impact.
  - `src/theme/tokens.test.ts:7` — only a mention in a comment, no assertion.
  - `src/screens/HomeScreen.test.tsx:50` — mention in a comment; its only related assertion is the absence of old scaffold colors (`#2f6fed`, `#1a1a1a`, `#e0e4ea`) over the full tree, and this contract introduces none of those values. Reading the full file (237 lines): no assertion touches the internal structure of the hero.
- Grep `vehicle-wireframe|vehicle-link-badge|vehicle-name|vehicle-platform|vehicle-info-card` → zero uses outside `VehicleInfoCard.tsx`/`VehicleInfoCard.test.tsx`. (This also verifies the premise of the SPEC's AC4.)
- Grep `toMatchSnapshot|app\.json|orientation` in `src/**/*.{ts,tsx}` → **zero results**: there are no snapshots to invalidate and no test that reads `app.json` (the orientation change has no possible or necessary unit test; it is verified in the manifest, see §8).

---

## 7. Risks and mitigations (prescribed upfront)

1. **Assertions on RN style arrays**: `props.style` can be an array. Mitigation already integrated in §5.3: use `toHaveStyle` (flattens by itself) for presence and `StyleSheet.flatten` to assert **absence** (test 6). Do not compare `props.style` by direct equality.
2. **`pointerEvents` prop vs. style**: in RN 0.72 both variants exist; the contract fixes the **prop** (canonical, and what test 5 reads via `props.pointerEvents`). If Dev put it in the style, test 5 would fail — it is not ambiguity, it is the normative form.
3. **Height collapse when taking the image out of the flow**: mitigated by design with `minHeight: 260` + `justifyContent: 'flex-end'` on the card (§4) — without this the hero shrinks ~140px and AC3 would fail visually even if the silhouette styles were correct.
4. **Clipping of the scaled transform on Android** (`overflow: 'hidden'` + `borderRadius` on transformed children has historical quirks on Android): the clipping is done on the **card** (a single level of clipping, same pattern as the web with `.hero-widget`). Not verifiable headless — covered by the user's manual verification AC3; if on device the rounded corner does not clip the silhouette, the cheap fallback is to re-add `overflow:'hidden'` + `borderRadius: radii.md` to `wireframeContainer` (post-AC3 decision, not of this cycle).
5. **Framing fidelity (object-position/transform-origin)**: no RN 0.72 equivalent — already accepted by the SPEC (FR3, note). Do not attempt to compensate for it in this cycle; noted for re-evaluation after AC3.
6. **Rotation**: zero code — hardcoded `Dimensions.get()` does not exist in `packages/mobile/src` (verified by the SPEC §Problem). No orientation listener or conditional layout is added. AC2 is manual by the user.

---

## 8. ORCHESTRATOR steps (not Tests or Dev)

1. Suite verification: `cd packages/mobile && ../../node_modules/.bin/jest.cmd --silent` (all tests, 353 previous + 9 new = 362 expected).
2. `expo prebuild --platform android --clean` in `packages/mobile` (FR2) and verification with grep that `android/app/src/main/AndroidManifest.xml` **no longer** contains `android:screenOrientation="portrait"` in the `.MainActivity` activity and **does** keep `orientation|screenSize` inside `android:configChanges` (AC1).
3. `gradlew assembleRelease` → installable APK (AC5, same criterion as SPEC 0030 AC4).
4. AC2 and AC3 remain as **manual verification by the user** on device — the SPEC already marks them so; Docs does NOT close them `[x]` without that evidence (CLAUDE.md rule).
5. FR5 (note in `docs/index.html` about the reversal of the portrait-only NFR of SPEC 0025) belongs to the Docs Agent, as a delta row/note — not a new section+nav.
