# DESIGN CONTRACT — SPEC 0034: Telemetry UI driven by the discovered catalog + identity redefinition

**Agent**: Architect · **Date**: 2026-07-22 · **Consumers**: Tests Agent and Dev Agent IN PARALLEL on disjoint files (`*.test.ts*` belongs ONLY to Tests; production belongs ONLY to Dev). Signatures, names, testIDs, UI texts and data shapes are NORMATIVE. RF6 (identity docs) is a block for the Docs Agent (§10), NOT for Dev/Tests except the rename of the Home button (code, Dev).

---

## 0. Summary and key decisions

1. **SIZE VERDICT — high-M bordering on L -> THE CUT THAT THE SPEC ITSELF ANTICIPATES IS APPLIED: RF5 (generic Dashboard) IS DEFERRED to SPEC 0035.** Justification: this SPEC already touches the 2 screens with the most pre-existing tests in the project, rewrites the pins layer (persisted format + default) and introduces a new hook+service; adding the generalization of `DashboardScreen` + `navigation/types.ts` + `DashboardScreen.test.tsx` (3 suites of 12 cases) exceeds the M range. The cut is clean because RF3 has the anticipated alternative ("prominent access to the advanced view"): Home stops navigating per-sensor to the Dashboard; the Dashboard keeps its VAG `{ sensor: SensorCatalogEntry }` contract intact until 0035. **OUT of this cycle**: full RF5, `DashboardScreen.tsx`, `navigation/types.ts`, `DashboardScreen.test.tsx`, and the CA6 clause "and the Dashboard of one of them renders with plausible values" (moves to 0035). **IN**: RF1, RF2, RF3, RF4, RF6, CA1-CA5, CA6 (only the Home/live telemetry part), CA7. The orchestrator adds the `## Scope reconciliation` section to the SPEC and **confirms it with the user** (CLAUDE.md §4.2) before closing; creates `specs/backlog/0035_FEATURE_GenericSensorDashboard.md` with what is deferred.
2. **Canonical UI key = ref `'PID:0C'` / `'DID:0093'`** (== `sensorKey` of 0032 == `refKey` of 0033) **in the WHOLE post-0034 telemetry layer**: persisted pins, store, grid, advanced view, `useLiveReadings`. Legacy DIDs `'IDE00193'` are **migrated on load** (`migrateStoredPin`, §5.3) — CA4: old pins survive converted to their canonical ref and keep rendering (byte-identical transport: `readCodeByRef('DID:0093')` -> `handler.readDataByIdentifier('IDE00193')`, contract 0033 §0.1).
3. **RF1 in two layers**: React-free service `loadIdentifiedCatalog()` (`services/identified_catalog.ts`, §6.1) = `loadDiscoveryReport(LOCAL_VEHICLE_ID, '7E0')` x `identifyCodes()` (0032); and hook `useIdentifiedCatalog()` (§6.2) with a **synchronous initial state = VAG fallback** (screens are never empty, not even before `ready` — CA2). Also fallback when discovery exists but has no SUPPORTED at all (no-empty-screen rule). The fallback is **identities** of the curated catalog, NEVER simulated readings (rule 0025): `payloadLength: 0`, `sampleBytes: []`, no values.
4. **`getDisplayMeta` is generalized to the WHOLE 0032 catalog (21 entries)** accepting canonical ref AND legacy odxId (§5.2). Key consequence: `TelemetryWidgetGrid`/`TelemetryWidgetCard`/`usePinnedWidgets`/`useLiveReadings`/`widget_store` **ARE NOT TOUCHED** — CA3 (pin `'PID:0C'` and see it live on Home) comes for free from the lib generalization.
5. **Default render heuristic (delegated decision, also governs 0035)**: the `vizKind` ALWAYS comes from the 0032 catalog `SensorDefinition` (curated per entry; authoring convention: `line` by default, `gauge` for quantities with meaningfully bounded min/max, `boolean` for BITFIELD). Unmodelled extras (`gaugeMax`, `thresholds`): curated `PRESENTATION_EXTRAS` (today only IDE00193); no entry -> `gaugeMax: null` (the Gauge falls back to `meta.max`, already implemented in `TelemetryWidgetCard:31`) and `thresholds: null`. **Unidentified** sensors -> **not renderable** (without a formula there is no value to plot): not pinnable, no viz; they are listed with technical label + hex payload + chip "Sin identificar" (Unidentified) (RF2).
6. **RF4 pin default**: `DEFAULT_PINNED` moves to the VAG canonical refs `['DID:0093','DID:0001','DID:0002']` (synchronous static fallback of the store). The **vehicle** default (first `MAX_WIDGETS` identified-with-formula of discovery) is resolved in `loadPinnedWidgets()` when there are no valid persisted pins (§6.4 + `defaultPinnedRefs`, §5.3). `MAX_WIDGETS = 3` is kept. No SQLite schema change (the `did` column now stores refs; the column name is kept).
7. **RF3 Home composition**: the `<SensorMenu .../>` block is replaced by the "Sensores del vehículo" (Vehicle sensors) panel (identified counter + discovery notice in fallback + prominent button to `TelemetryAdvanced`, §7.1). **`SensorMenu.tsx` and `SensorMenu.test.tsx` ARE DELETED** (left without a consumer — verified by grep: only HomeScreen imported it). The `home-diagnostic-button` button is renamed to **"Probar conexión"** (Test connection) (same testID, same navigation to `Diagnostic`).
8. **Complete affected-files grep (§35/§36/§44) in §9**: 5 test files are updated/deleted IN THIS CYCLE (all assigned to the Tests Agent); 12+ suites touching the same symbols stay green BY DESIGN (test-by-test table with the reason).
9. **Zero new dependencies. Zero native changes** (nothing in app.json/eas.json/gradle -> no prebuild/APK in the headless cycle). CA6/CA7 stay `[ ]` (manual user verification).
10. **Oracles**: this SPEC introduces no new arithmetic — names/units/ranges cited come from the programmatically verified 0032 catalog (contract 0032 §5) and the mapping `IDE00193->DID:0093 / IDE00201->DID:0001 / IDE00202->DID:0002` is the normative `vag_did_catalog.json` (0032 §4, consistent with `defaultDidMap()` in `did_codec.ts`). The only new format (`sampleBytesHex`) has trivial cases specified (§8.7).

---

## 1. Files

| File (under `E:\Code\Coche\`) | Action | Agent |
|---|---|---|
| `packages/mobile/src/core/value_objects/sensor_definition.ts` | MODIFIED (adds `parseSensorKey`, §5.1) | Dev |
| `packages/mobile/src/lib/identify_codes.ts` | MODIFIED (adds `isIdentified`, `fallbackVagSensors`, §5.4) | Dev |
| `packages/mobile/src/lib/discovered_code_view.ts` | MODIFIED (adds `sampleBytesHex`, §5.5) | Dev |
| `packages/mobile/src/lib/sensor_display_catalog.ts` | REWRITTEN (whole file §5.2-5.3) | Dev |
| `packages/mobile/src/services/identified_catalog.ts` | NEW (§6.1) | Dev |
| `packages/mobile/src/hooks/useIdentifiedCatalog.ts` | NEW (§6.2) | Dev |
| `packages/mobile/src/services/discovery_runner.ts` | MODIFIED (exports `DEFAULT_ECU_ADDRESS`, §6.3) | Dev |
| `packages/mobile/src/services/widget_repository.ts` | MODIFIED (`loadPinnedWidgets`, §6.4) | Dev |
| `packages/mobile/src/screens/HomeScreen.tsx` | MODIFIED (§7.1) | Dev |
| `packages/mobile/src/screens/TelemetryAdvancedScreen.tsx` | REWRITTEN (whole file §7.2) | Dev |
| `packages/mobile/src/components/SensorMenu.tsx` | **DELETED** | Dev |
| `packages/mobile/src/services/identified_catalog.test.ts` | NEW (§8.1) | Tests |
| `packages/mobile/src/hooks/useIdentifiedCatalog.test.ts` | NEW (§8.2) | Tests |
| `packages/mobile/src/lib/sensor_display_catalog.test.ts` | UPDATED (§8.3) | Tests |
| `packages/mobile/src/services/widget_repository.test.ts` | UPDATED (§8.4) | Tests |
| `packages/mobile/src/screens/HomeScreen.test.tsx` | UPDATED (§8.5) | Tests |
| `packages/mobile/src/screens/TelemetryAdvancedScreen.test.tsx` | REWRITTEN (§8.6) | Tests |
| `packages/mobile/src/lib/identify_codes.test.ts` | UPDATED (additive block §8.7) | Tests |
| `packages/mobile/src/lib/discovered_code_view.test.ts` | UPDATED (additive block §8.7) | Tests |
| `packages/mobile/src/components/SensorMenu.test.tsx` | **DELETED** | Tests |
| `CLAUDE.md`, `README.md`, `docs/index.html` | MODIFIED (RF6, block §10) | Docs |

**NOT TOUCHED** (production): `DashboardScreen.tsx`, `navigation/types.ts` (RF5 deferred), `TelemetryWidgetGrid.tsx`, `TelemetryWidgetCard.tsx`, `usePinnedWidgets.ts`, `useLiveReadings.ts`, `widget_store.ts`, `sensor_catalog.ts`, `sensor_reader.ts`, `discovery_repository.ts`, `SettingsScreen.tsx`, `db/schema.ts` (the `pinned_widgets` table and its `did` column are kept as is), 0032 catalogs/loaders, nothing in `packages/backend` or `packages/shared`. **NO test not listed above is touched** (full table in §9).

---

## 2. Delegated decisions — explicit answer

- **Home composition (RF3)**: Revlink 0025 shell INTACT (AppHeader + VehicleInfoCard + TelemetryWidgetGrid + health cards + quick actions + alerts); the `SensorMenu` is replaced by the `home-sensor-catalog` panel (§7.1) with prominent access to the advanced view. Button "Diagnóstico BLE (RF7)" -> text "Probar conexión", same `home-diagnostic-button` and `navigate('Diagnostic')`.
- **Render heuristic (RF5-partial in force for RF2/RF4)**: §0.5.
- **Pin migration (RF4)**: REAL persisted format verified by grep: the table `pinned_widgets(did, position)` stores the raw strings the UI pins — today ODX DIDs `'IDE00193'/'IDE00201'/'IDE00202'` (seeded by pre-0034 `DEFAULT_PINNED` and by `savePinnedWidgets` write-through). Migration: **on load**, `migrateStoredPin` maps odxId->canonical ref via `loadVagCatalog()` (`'IDE00193'->'DID:0093'`, `'IDE00201'->'DID:0001'`, `'IDE00202'->'DID:0002'`); canonical refs pass as is; unknown strings are kept and filtered by `sanitizePinned` (-> if everything ends up invalid, vehicle default). The first `toggle` after hydration re-persists already in canonical format (existing write-through, no extra code).
- **Size/cut**: §0.1.

---

## 3. Risks and mitigations (applied up front, lesson §4)

- **R1 — Render loop in the advanced view** (the history `useEffect` depends on `readings`): `identifiedRefs` and `unidentified` go in `useMemo` over `sensors` (stable identity: the hook does ONE `setState` on hydration); the effect pattern is the same one already validated in 0026. Review must verify it explicitly (lesson §12).
- **R2 — `act()` warnings / real SQLite in screen tests**: `useIdentifiedCatalog` is MOCKED in `HomeScreen.test`/`TelemetryAdvancedScreen.test` (just as `usePinnedWidgets`/`useLiveReadings` already are); its real behaviour is covered in §8.1/§8.2.
- **R3 — Heavy import chain in node tests** (`identified_catalog` -> `discovery_runner` -> `sensor_reader`/zustand): verified — `VgateStack`/`DiscoveryReport`/`DidScanProgress` are used only in type position (ts-jest elides them) and the rest of the chain already loads in `SettingsScreen.test`/`widget_repository.test`. If an unexpected RN import still appeared, the authorized mitigation is to move `LOCAL_VEHICLE_ID`/`DEFAULT_ECU_ADDRESS` to `services/identified_catalog.ts` and re-export them from `discovery_runner` — NEVER mock just to silence it.
- **R4 — testIDs with `:`** (`telemetry-widget-DID:0093`): React Native accepts any string as testID and RTL queries are by equality/regex — the existing regex of `TelemetryWidgetGrid.test` (`/^telemetry-widget-(?!empty|grid)/`) keeps working. No changes.
- **R5 — VAG catalog flash before hydration** (initial fallback state -> swap to discovery after loading): accepted and documented — it is the price of CA2 (never empty); the swap is a single re-render. CA7 (manual) validates it visually.
- **R6 — Double format in the same list** (pins `'IDE00193'` and `'DID:0093'` coexisting): `sanitizePinned` migrates BEFORE dedupe -> they collapse into a single ref. Dedicated test §8.3.
- **R7 — `refs.join(',')` of `useLiveReadings`**: canonical refs contain no commas — format invariant (`^(PID|DID):[0-9A-F]+$`). No changes in the hook.

---

## 4. (reserved — no new shared types outside the files below)

---

## 5. Pure lib — normative code

### 5.1 `core/value_objects/sensor_definition.ts` — APPEND at the end (nothing existing is touched)

```ts
const SENSOR_KEY_PATTERN = /^(PID|DID):([0-9A-F]+)$/;

/**
 * Inverse of sensorKey (SPEC 0034): 'PID:0C' -> { kind: 'PID', code: '0C' };
 * any other string (e.g. the legacy odxId 'IDE00193') -> null.
 * Note: deliberately duplicates the parseRefString pattern (sensor_reader,
 * 0033) so as not to invert the core<-services dependency; keep in sync.
 */
export function parseSensorKey(key: string): { kind: CodeKind; code: string } | null {
  const match = SENSOR_KEY_PATTERN.exec(key);
  if (!match) {
    return null;
  }
  return { kind: match[1] === 'PID' ? 'PID' : 'DID', code: match[2] };
}
```

### 5.2-5.3 `lib/sensor_display_catalog.ts` — RESULTING WHOLE FILE

```ts
import type { SensorCatalogEntry } from '@/lib/sensor_catalog';
import { loadVagCatalog, catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import { parseSensorKey, sensorKey } from '@/core/value_objects/sensor_definition';
import type { CodeKind } from '@/core/value_objects/discovered_code';

/**
 * PRESENTATION metadata per canonical ref ('PID:0C'/'DID:0093') or legacy
 * odxId ('IDE00193'), resolved over the WHOLE 0032 catalog (SPEC 0034, RF2/
 * RF4). Render heuristic: vizKind ALWAYS comes from the curated SensorDefinition;
 * unmodelled extras (gaugeMax/thresholds) from PRESENTATION_EXTRAS;
 * no extras -> gaugeMax null (the Gauge falls back to meta.max) and thresholds null.
 */

export type VizKind = 'line' | 'gauge' | 'boolean';

export interface GaugeThreshold {
  limit?: number;
  state: 'ok' | 'warn' | 'danger';
  text: string;
}

export interface DisplayMeta {
  category: string;
  vizKind: VizKind;
  decimals: number;
  gaugeMax: number | null; // gauge ceiling; null for line/boolean
  thresholds: readonly GaugeThreshold[] | null;
}

export interface ResolvedDisplayMeta extends DisplayMeta, SensorCatalogEntry {} // + did/name/unit/kind/min/max

export const MAX_WIDGETS = 3;

/** Canonical refs of the curated VAG catalog, in file order (0032 §4). */
const VAG_REFS: readonly string[] = loadVagCatalog().map((d) => sensorKey(d.kind, d.code));

/** Synchronous static fallback (no discovery): the 3 VAG HVAC as canonical refs (RF4). */
export const DEFAULT_PINNED: readonly string[] = VAG_REFS.slice(0, MAX_WIDGETS);

/**
 * Presentation extras not yet modelled in SensorDefinition (gauge ceiling
 * and thresholds), keyed by odxId (VAG entries) or canonical ref (the rest).
 * Values identical to the pre-SPEC 0032 hardcode.
 */
const PRESENTATION_EXTRAS: Readonly<Record<string, Pick<DisplayMeta, 'gaugeMax' | 'thresholds'>>> = {
  IDE00193: {
    gaugeMax: 30,
    thresholds: [
      { limit: 18, state: 'ok', text: 'Normal' },
      { limit: 25, state: 'warn', text: 'Elevada' },
      { state: 'danger', text: 'Crítica' }
    ]
  }
};

function presentationExtras(def: SensorDefinition): Pick<DisplayMeta, 'gaugeMax' | 'thresholds'> {
  const key = def.odxId ?? sensorKey(def.kind, def.code);
  return PRESENTATION_EXTRAS[key] ?? { gaugeMax: null, thresholds: null };
}

function toDisplayMeta(def: SensorDefinition): DisplayMeta {
  return { category: def.category, vizKind: def.vizKind, decimals: def.decimals, ...presentationExtras(def) };
}

/** Legacy registry by odxId (0026 backward compat; asserted by the 0026 tests). Identical to pre-0034. */
export const DISPLAY_META: Readonly<Record<string, DisplayMeta>> = Object.fromEntries(
  loadVagCatalog().map((def): [string, DisplayMeta] => [def.odxId ?? def.code, toDisplayMeta(def)])
);

/** Resolves the SensorDefinition behind a canonical ref or a legacy odxId. */
function definitionForRef(ref: string): SensorDefinition | undefined {
  if (parseSensorKey(ref)) {
    return catalogIndex().get(ref);
  }
  return loadVagCatalog().find((d) => d.odxId === ref);
}

/**
 * ref/odxId -> domain + presentation over the WHOLE 0032 catalog (21 entries).
 * undefined if there is no entry (e.g. an unidentified SUPPORTED code: without a
 * formula there is no render — not pinnable, RF2). The result's `did` = the input
 * ref (the caller's UI key), it is NOT normalized.
 */
export function getDisplayMeta(ref: string): ResolvedDisplayMeta | undefined {
  const def = definitionForRef(ref);
  if (!def) {
    return undefined;
  }
  return {
    did: ref,
    name: def.name,
    unit: def.unit,
    kind: def.decode.type === 'BITFIELD' ? 'BITFIELD' : 'LINEAR',
    min: def.min,
    max: def.max,
    ...toDisplayMeta(def)
  };
}

/** Label of the "all" category. */
export const ALL_CATEGORY = 'Todos';

/** ['Todos', ...categories present in order of appearance]. OCP: derived from the catalog. */
export function listCategories(refs: readonly string[]): string[] {
  const seen: string[] = [];
  for (const ref of refs) {
    const category = getDisplayMeta(ref)?.category;
    if (category && !seen.includes(category)) {
      seen.push(category);
    }
  }
  return [ALL_CATEGORY, ...seen];
}

/** Refs that pass the filter. ALL_CATEGORY -> all. Pure function (CA7 0026). */
export function filterByCategory(refs: readonly string[], category: string): string[] {
  if (category === ALL_CATEGORY) {
    return [...refs];
  }
  return refs.filter((r) => getDisplayMeta(r)?.category === category);
}

/** Pin button state. (ported from telemetry_advanced.js) */
export type PinState = 'pinned' | 'available' | 'limit';

export function pinButtonState(ref: string, pinned: readonly string[]): PinState {
  if (pinned.includes(ref)) {
    return 'pinned';
  }
  return pinned.length >= MAX_WIDGETS ? 'limit' : 'available';
}

export const PIN_LABELS: Record<PinState, string> = {
  pinned: 'Anclado ✓',
  available: 'Anclar a inicio',
  limit: 'Límite alcanzado'
};

/**
 * RF4/CA4 migration: a pre-0034 persisted odxId ('IDE00193') -> its canonical
 * ref ('DID:0093'); a canonical ref passes as is; an unknown string
 * is returned unchanged (sanitizePinned will filter it).
 */
export function migrateStoredPin(stored: string): string {
  if (parseSensorKey(stored)) {
    return stored;
  }
  const def = loadVagCatalog().find((d) => d.odxId === stored);
  return def ? sensorKey(def.kind, def.code) : stored;
}

/** Migrates + dedupes + filters to renderable refs + caps to MAX_WIDGETS. MAY return empty (the caller supplies the fallback). */
export function sanitizePinned(stored: readonly string[]): string[] {
  const migrated = stored.map(migrateStoredPin);
  return [...new Set(migrated)].filter((r) => getDisplayMeta(r) !== undefined).slice(0, MAX_WIDGETS);
}

/** normalizePinned from 0026, generalized: never empty -> DEFAULT_PINNED. */
export function normalizePinned(stored: readonly string[]): string[] {
  const valid = sanitizePinned(stored);
  return valid.length ? valid : [...DEFAULT_PINNED];
}

/** Minimal shape needed by the pin default (IdentifiedSensor is structurally assignable). */
export interface PinCandidate {
  readonly identified: boolean;
  readonly kind: CodeKind;
  readonly code: string;
}

/** RF4: vehicle default = first MAX_WIDGETS identified-with-formula; no identified -> VAG. */
export function defaultPinnedRefs(sensors: readonly PinCandidate[]): string[] {
  const refs = sensors
    .filter((s) => s.identified)
    .map((s) => sensorKey(s.kind, s.code))
    .slice(0, MAX_WIDGETS);
  return refs.length ? refs : [...DEFAULT_PINNED];
}
```

### 5.4 `lib/identify_codes.ts` — ADD (import `loadVagCatalog` in the header; nothing existing is touched)

```ts
/** Type guard for narrowing in screens (SPEC 0034). */
export function isIdentified(s: IdentifiedSensor): s is IdentifiedKnownSensor {
  return s.identified;
}

/** Technical label without a DiscoveredCode (same format as codeLabel: 'PID 0C' / 'IDE0093'). */
function syntheticLabel(kind: CodeKind, code: string): string {
  return kind === 'PID' ? `PID ${code}` : `IDE${code}`;
}

/**
 * RF1 fallback (SPEC 0034): the curated VAG catalog as synthetic
 * identified sensors when there is no persisted discovery.
 * Identities, not readings: payloadLength 0 and sampleBytes [] — the curated
 * catalog NEVER invents data (rule 0025).
 */
export function fallbackVagSensors(ecuAddress: string = '7E0'): IdentifiedKnownSensor[] {
  return loadVagCatalog().map((definition) => ({
    kind: definition.kind,
    code: definition.code,
    ecuAddress,
    label: syntheticLabel(definition.kind, definition.code),
    payloadLength: 0,
    sampleBytes: [],
    identified: true,
    definition
  }));
}
```

### 5.5 `lib/discovered_code_view.ts` — APPEND at the end (nothing existing is touched)

```ts
/** Sampled payload -> readable hex: [0x1A, 0xF8] -> '1A F8'; empty -> '—' (SPEC 0034, RF2). */
export function sampleBytesHex(bytes: readonly number[]): string {
  if (bytes.length === 0) {
    return '—';
  }
  return bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}
```

---

## 6. Services and hooks — normative code

### 6.1 `services/identified_catalog.ts` (NEW — whole file)

```ts
import { loadDiscoveryReport } from '@/services/discovery_repository';
import { LOCAL_VEHICLE_ID, DEFAULT_ECU_ADDRESS } from '@/services/discovery_runner';
import { identifyCodes, fallbackVagSensors } from '@/lib/identify_codes';
import type { IdentifiedSensor } from '@/lib/identify_codes';

/** Origin of the sensor list exposed to the UI (RF1). */
export type CatalogSource = 'discovery' | 'fallback';

export interface IdentifiedCatalogResult {
  readonly sensors: readonly IdentifiedSensor[];
  readonly source: CatalogSource;
}

/** Synchronous fallback (CA2): identities of the curated VAG catalog — screens never empty. */
export function fallbackCatalog(): IdentifiedCatalogResult {
  return { sensors: fallbackVagSensors(DEFAULT_ECU_ADDRESS), source: 'fallback' };
}

/**
 * RF1, React-free core: persisted DiscoveredCodes (SQLite, the app's single
 * vehicle/ECU pair) x identifyCodes (0032). With no discovery, with no
 * SUPPORTED at all, or on error -> VAG fallback. Never throws (pattern
 * loadPinnedWidgets: resilience by degradation, not by exception).
 */
export async function loadIdentifiedCatalog(): Promise<IdentifiedCatalogResult> {
  try {
    const report = await loadDiscoveryReport(LOCAL_VEHICLE_ID, DEFAULT_ECU_ADDRESS);
    if (report) {
      const sensors = identifyCodes(report.codes);
      if (sensors.length > 0) {
        return { sensors, source: 'discovery' };
      }
    }
  } catch {
    // resilient: falls back
  }
  return fallbackCatalog();
}
```

### 6.2 `hooks/useIdentifiedCatalog.ts` (NEW — whole file)

```ts
import { useEffect, useRef, useState } from 'react';
import { loadIdentifiedCatalog, fallbackCatalog } from '@/services/identified_catalog';
import type { CatalogSource } from '@/services/identified_catalog';
import type { IdentifiedSensor } from '@/lib/identify_codes';

/** State exposed by useIdentifiedCatalog (RF1). */
export interface UseIdentifiedCatalog {
  sensors: readonly IdentifiedSensor[];
  source: CatalogSource;
  ready: boolean;
}

/**
 * RF1: unified data source of the telemetry screens. Hydrates ONCE on
 * mount (usePinnedWidgets pattern); initial state = synchronous VAG
 * fallback, so no screen is empty, not even before ready (CA2).
 * Resilient: a load failure keeps the fallback and sets ready.
 */
export function useIdentifiedCatalog(): UseIdentifiedCatalog {
  const [state, setState] = useState<UseIdentifiedCatalog>(() => ({ ...fallbackCatalog(), ready: false }));
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return; // hydrate exactly once
    startedRef.current = true;
    let cancelled = false;
    loadIdentifiedCatalog()
      .then((result) => {
        if (!cancelled) setState({ ...result, ready: true });
      })
      .catch(() => {
        if (!cancelled) setState((prev) => ({ ...prev, ready: true }));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return state;
}
```

### 6.3 `services/discovery_runner.ts` — ADD next to `LOCAL_VEHICLE_ID` (nothing else is touched)

```ts
/** Default target ECU of the single-vehicle app (same constant used by CodeDiscoveryService). */
export const DEFAULT_ECU_ADDRESS = '7E0';
```

### 6.4 `services/widget_repository.ts` — `loadPinnedWidgets` REWRITTEN (imports and `savePinnedWidgets` + `logWidgetError` + `PinnedRow` are kept; the imports become)

```ts
import { execAsync, initConnectionTables } from '@/db/database';
import { PINNED_WIDGETS_TABLE } from '@/db/schema';
import { DEFAULT_PINNED, sanitizePinned, defaultPinnedRefs } from '@/lib/sensor_display_catalog';
import { loadIdentifiedCatalog } from '@/services/identified_catalog';
import { logWarn } from '@/lib/logger';
```

```ts
/**
 * Reads the pins (ORDER BY position), migrates the legacy format 'IDE00193' ->
 * 'DID:0093' (RF4/CA4) and filters to renderable refs. No valid pins ->
 * vehicle default (first identified from discovery; VAG if there is
 * none). Error -> DEFAULT_PINNED. Never throws.
 */
export async function loadPinnedWidgets(): Promise<string[]> {
  try {
    await initConnectionTables();
    const result = await execAsync(
      `SELECT did FROM ${PINNED_WIDGETS_TABLE} ORDER BY position ASC`
    );
    const stored = (result.rows._array as PinnedRow[]).map((r) => r.did);
    const valid = sanitizePinned(stored);
    if (valid.length > 0) {
      return valid;
    }
    const catalog = await loadIdentifiedCatalog();
    return defaultPinnedRefs(catalog.sensors);
  } catch (err) {
    logWidgetError('loadPinnedWidgets', err);
    return [...DEFAULT_PINNED];
  }
}
```

`savePinnedWidgets` VERBATIM unchanged (persists whatever arrives; after hydration the store already contains canonical refs, so the write-through re-persists migrated with no extra code).

---

## 7. Screens — normative code

### 7.1 `screens/HomeScreen.tsx` — normative diff

**Imports**: REMOVE `SensorMenu` and `SENSOR_CATALOG`/`SensorCatalogEntry`; ADD:

```ts
import { useIdentifiedCatalog } from '@/hooks/useIdentifiedCatalog';
import { isIdentified } from '@/lib/identify_codes';
```

**Component body**: REMOVE `handleSelect`; ADD after `const readings = useLiveReadings(pinned);`:

```ts
const { sensors, source } = useIdentifiedCatalog();
const identifiedCount = sensors.filter(isIdentified).length;
```

**JSX**: the block `<SensorMenu sensors={SENSOR_CATALOG} onSelect={handleSelect} />` is REPLACED by:

```tsx
<View testID="home-sensor-catalog" style={styles.catalogPanel}>
  <View style={styles.alertsHeader}>
    <Text style={styles.alertsTitle}>Sensores del vehículo</Text>
    <Text testID="home-sensor-catalog-count" style={styles.alertsCount}>
      {identifiedCount}
    </Text>
  </View>
  {source === 'fallback' && (
    <Text testID="home-discovery-notice" style={styles.alertsEmpty}>
      Catálogo de ejemplo (VAG). Ejecuta el descubrimiento en Ajustes para listar los sensores de tu vehículo.
    </Text>
  )}
  <Pressable
    testID="home-open-telemetry"
    accessibilityRole="button"
    onPress={() => navigation?.navigate('TelemetryAdvanced')}
    style={[styles.action, styles.actionPrimary, styles.catalogButton]}
  >
    <Text style={styles.actionPrimaryLabel}>Ver telemetría del vehículo</Text>
  </Pressable>
</View>
```

**Diagnostic button** (RF6, same testID and navigation): the text `Diagnóstico BLE (RF7)` becomes `Probar conexión`.

**Styles**: ADD to `styles` (the rest verbatim):

```ts
catalogPanel: {
  backgroundColor: colors.surface,
  borderWidth: StyleSheet.hairlineWidth,
  borderColor: colors.border,
  borderRadius: radii.md,
  padding: spacing.lg,
  gap: spacing.md,
},
catalogButton: {
  marginTop: spacing.xs,
},
```

Component doc-comment: update the mention "SensorMenu (SPEC 0008)" to "sensor catalog panel (SPEC 0034)".

### 7.2 `screens/TelemetryAdvancedScreen.tsx` — RESULTING WHOLE FILE

```tsx
import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, ScrollView, Modal, StyleSheet } from 'react-native';
import { pushReading } from '@/lib/sensor_status';
import {
  ALL_CATEGORY,
  listCategories,
  filterByCategory,
  getDisplayMeta,
  pinButtonState,
  PIN_LABELS
} from '@/lib/sensor_display_catalog';
import { isIdentified, type UnidentifiedSensor } from '@/lib/identify_codes';
import { sampleBytesHex } from '@/lib/discovered_code_view';
import { sensorKey } from '@/core/value_objects/sensor_definition';
import { useIdentifiedCatalog } from '@/hooks/useIdentifiedCatalog';
import { usePinnedWidgets } from '@/hooks/usePinnedWidgets';
import { useLiveReadings } from '@/hooks/useLiveReadings';
import { TelemetryWidgetCard } from '@/components/TelemetryWidgetCard';
import { LineChart } from '@/components/LineChart';
import { colors, spacing, radii, fonts } from '@/theme/tokens';
import type { TelemetryAdvancedScreenProps } from '@/navigation/types';

/** Category filter chip. */
function FilterChip({ cat, active, onPress }: { cat: string; active: boolean; onPress: () => void }): React.JSX.Element {
  return (
    <Pressable testID={`adv-filter-${cat}`} accessibilityRole="button" onPress={onPress} style={[styles.chip, active && styles.chipActive]}>
      <Text style={[styles.chipLabel, active && styles.chipLabelActive]}>{cat}</Text>
    </Pressable>
  );
}

/** Row of a SUPPORTED code without a catalog entry (RF2): label + payload + chip. No viz or pinning. */
function UnknownRow({ sensor }: { sensor: UnidentifiedSensor }): React.JSX.Element {
  const base = `adv-unknown-${sensor.kind}-${sensor.code}`;
  return (
    <View testID={base} style={styles.unknownRow}>
      <Text testID={`${base}-label`} style={styles.unknownLabel}>
        {sensor.label}
      </Text>
      <Text testID={`${base}-payload`} style={styles.unknownPayload}>
        {sampleBytesHex(sensor.sampleBytes)}
      </Text>
      <Text testID={`${base}-status`} style={styles.unknownChip}>
        Sin identificar
      </Text>
    </View>
  );
}

/**
 * Catalog-driven advanced view (SPEC 0034, RF2): lists the vehicle's sensors
 * (useIdentifiedCatalog: persisted discovery x 0032 catalog,
 * VAG fallback with notice) + category filter chips + pin/unpin
 * per row (canonical refs, same state as Home) + chart modal for
 * vizKind 'line' + section of unidentified codes. Optional `_props` ->
 * mountable in tests without a navigator.
 */
export function TelemetryAdvancedScreen(_props?: Partial<TelemetryAdvancedScreenProps>): React.JSX.Element {
  const [activeCat, setActiveCat] = useState<string>(ALL_CATEGORY);
  const [expandedRef, setExpandedRef] = useState<string | null>(null);
  const { sensors, source } = useIdentifiedCatalog();
  const { pinned, toggle } = usePinnedWidgets();

  const identifiedRefs = useMemo(
    () => sensors.filter(isIdentified).map((s) => sensorKey(s.kind, s.code)),
    [sensors]
  );
  const unidentified = useMemo(() => sensors.filter((s): s is UnidentifiedSensor => !s.identified), [sensors]);

  const readings = useLiveReadings(identifiedRefs);
  const [history, setHistory] = useState<Record<string, number[]>>({});

  useEffect(() => {
    setHistory((prev) => {
      const next: Record<string, number[]> = { ...prev };
      for (const ref of identifiedRefs) {
        const r = readings[ref];
        if (r) next[ref] = pushReading(prev[ref] ?? [], r.value);
      }
      return next;
    });
  }, [readings, identifiedRefs]);

  const categories = useMemo(() => listCategories(identifiedRefs), [identifiedRefs]);
  const visibleRefs = filterByCategory(identifiedRefs, activeCat);
  const expandedMeta = expandedRef ? getDisplayMeta(expandedRef) : undefined;

  return (
    <View testID="telemetry-advanced-screen" style={styles.screen}>
      <View testID="adv-filters" style={styles.filters}>
        {categories.map((cat) => (
          <FilterChip key={cat} cat={cat} active={cat === activeCat} onPress={() => setActiveCat(cat)} />
        ))}
      </View>
      <ScrollView testID="adv-sensor-list" contentContainerStyle={styles.list}>
        {source === 'fallback' && (
          <Text testID="adv-discovery-notice" style={styles.notice}>
            Catálogo de ejemplo (VAG). Ejecuta el descubrimiento en Ajustes para listar los sensores de tu vehículo.
          </Text>
        )}
        {visibleRefs.map((ref) => {
          const meta = getDisplayMeta(ref);
          if (!meta) return null;
          const st = pinButtonState(ref, pinned);
          return (
            <View key={ref} testID={`adv-row-${ref}`} style={styles.row}>
              <Text testID={`adv-row-${ref}-category`} style={styles.rowCategory}>
                {meta.category}
              </Text>
              <TelemetryWidgetCard testID={`adv-viz-${ref}`} meta={meta} reading={readings[ref] ?? null} history={history[ref]} />
              {meta.vizKind === 'line' && (
                <Pressable testID={`adv-expand-${ref}`} accessibilityRole="button" onPress={() => setExpandedRef(ref)} style={styles.rowButton}>
                  <Text style={styles.rowButtonLabel}>Ampliar</Text>
                </Pressable>
              )}
              <Pressable
                testID={`adv-pin-${ref}`}
                accessibilityRole="button"
                disabled={st === 'limit'}
                onPress={() => toggle(ref)}
                style={[styles.rowButton, st === 'limit' && styles.rowButtonDisabled]}
              >
                <Text style={styles.rowButtonLabel}>{PIN_LABELS[st]}</Text>
              </Pressable>
            </View>
          );
        })}
        {unidentified.length > 0 && (
          <View testID="adv-unidentified-section" style={styles.unknownSection}>
            <Text style={styles.unknownTitle}>Sin identificar</Text>
            {unidentified.map((s) => (
              <UnknownRow key={`${s.kind}:${s.code}`} sensor={s} />
            ))}
          </View>
        )}
      </ScrollView>
      {expandedRef !== null && expandedMeta && (
        <Modal testID="adv-chart-modal" visible transparent animationType="fade" onRequestClose={() => setExpandedRef(null)}>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>{expandedMeta.name}</Text>
              <LineChart
                points={history[expandedRef] ?? []}
                width={340}
                height={260}
                min={expandedMeta.min ?? 0}
                max={expandedMeta.max ?? 25}
              />
              <Pressable testID="adv-chart-close" accessibilityRole="button" onPress={() => setExpandedRef(null)} style={styles.rowButton}>
                <Text style={styles.rowButtonLabel}>Cerrar</Text>
              </Pressable>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}
```

**Styles**: the current ones VERBATIM, ADDING:

```ts
notice: {
  color: colors.muted,
  fontFamily: fonts.mono,
  fontSize: 12
},
unknownSection: {
  gap: spacing.sm,
  marginTop: spacing.md
},
unknownTitle: {
  color: colors.muted,
  fontFamily: fonts.mono,
  fontSize: 11,
  letterSpacing: 1
},
unknownRow: {
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'space-between',
  backgroundColor: colors.surface,
  borderWidth: StyleSheet.hairlineWidth,
  borderColor: colors.border,
  borderRadius: radii.sm,
  paddingHorizontal: spacing.md,
  paddingVertical: spacing.sm,
  gap: spacing.sm
},
unknownLabel: {
  color: colors.fg,
  fontFamily: fonts.mono,
  fontSize: 13
},
unknownPayload: {
  flex: 1,
  color: colors.muted,
  fontFamily: fonts.mono,
  fontSize: 12,
  textAlign: 'center'
},
unknownChip: {
  color: colors.warn,
  fontFamily: fonts.mono,
  fontSize: 11
}
```

(`colors.warn` exists in tokens — used by `SettingsScreen.statusChipColor`.)

---

## 8. EXACT test specification (Tests Agent)

Strict-TS rules (lesson §37): zero implicit `any`; `DiscoveredCode` fixtures ALWAYS via `DiscoveredCode.create` (SUPPORTED requires coherent `payloadLength`+`sampleBytes`; LOCKED/NEGATIVE require `nrc`); `DiscoveryReport` via `DiscoveryReport.create`. Screens with `@testing-library/react-native`. **Normative shared fixture helper** (repeat per file, do not create a shared module):

```ts
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import type { IdentifiedKnownSensor, UnidentifiedSensor, IdentifiedSensor } from '@/lib/identify_codes';
import type { CodeKind } from '@/core/value_objects/discovered_code';

function identifiedFixture(kind: CodeKind, code: string): IdentifiedKnownSensor {
  const definition = catalogIndex().get(`${kind}:${code}`);
  if (!definition) throw new Error(`fixture: ${kind}:${code} is not in the 0032 catalog`);
  return {
    kind, code, ecuAddress: '7E0',
    label: kind === 'PID' ? `PID ${code}` : `IDE${code}`,
    payloadLength: 0, sampleBytes: [], identified: true, definition
  };
}

function unknownFixture(kind: CodeKind, code: string, sampleBytes: number[]): UnidentifiedSensor {
  return {
    kind, code, ecuAddress: '7E0',
    label: kind === 'PID' ? `PID ${code}` : `IDE${code}`,
    payloadLength: sampleBytes.length, sampleBytes, identified: false
  };
}
```

### 8.1 `src/services/identified_catalog.test.ts` (NEW)

Repository mock (the rest of the chain is real and pure):

```ts
const mockLoadReport = jest.fn();
jest.mock('@/services/discovery_repository', () => ({
  loadDiscoveryReport: (...a: unknown[]) => mockLoadReport(...a)
}));

import { loadIdentifiedCatalog, fallbackCatalog } from './identified_catalog';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
```

Helper `supported(kind, id, sampleBytes)` identical to the one in `identify_codes.test.ts` (0032 §8.2). `beforeEach`: `jest.clearAllMocks()`.

- `it('queries the (LOCAL_VEHICLE_ID, 7E0) pair')`: `mockLoadReport.mockResolvedValue(null); await loadIdentifiedCatalog();` -> `expect(mockLoadReport).toHaveBeenCalledWith('seat-ibiza-6f', '7E0');`
- `it('CA1: crosses discovery with the catalog and only exposes SUPPORTED')`: report `DiscoveryReport.create('seat-ibiza-6f', '7E0', [supported('PID','0C',[0x1a,0xf8]), supported('PID','0D',[0x78]), supported('DID','0093',[0x18]), supported('PID','AB',[0x01,0x02]), DiscoveredCode.create({kind:'PID', id:'05', ecuAddress:'7E0', status:'NOT_SUPPORTED'}), DiscoveredCode.create({kind:'DID', id:'0001', ecuAddress:'7E0', status:'LOCKED', nrc:0x33})])` -> result: `source === 'discovery'`, `sensors` `toHaveLength(4)`, order preserved; `sensors[0]` identified true with `definition.name === 'Régimen motor'`; `sensors[1].identified === true` (`'Velocidad del vehículo'`); `sensors[2]` (`'Presión Refrigerante HVAC'`, `definition.odxId === 'IDE00193'`); `sensors[3].identified === false` with `label === 'PID AB'`.
- `it('CA2: without persisted discovery returns the VAG fallback')`: `mockLoadReport.mockResolvedValue(null)` -> `source === 'fallback'`, `sensors` length 3, all `identified === true`, `sensors.map((s) => s.code)` `toEqual(['0093','0001','0002'])`, `sensors[0].label === 'IDE0093'`, `payloadLength === 0` and `sampleBytes` `toEqual([])` in all.
- `it('a discovery without any SUPPORTED falls back (screens never empty)')`: report with only NOT_SUPPORTED/INCONCLUSIVE -> `source === 'fallback'`.
- `it('a repository failure falls back without throwing')`: `mockLoadReport.mockRejectedValue(new Error('sqlite'))` -> resolves with `source === 'fallback'`.
- `it('fallbackCatalog is synchronous and marks source fallback')`: `fallbackCatalog().source === 'fallback'` and `sensors` length 3.

### 8.2 `src/hooks/useIdentifiedCatalog.test.ts` (NEW)

```ts
const mockLoadCatalog = jest.fn();
jest.mock('@/services/identified_catalog', () => {
  const actual = jest.requireActual('@/services/identified_catalog');
  return { ...actual, loadIdentifiedCatalog: () => mockLoadCatalog() };
});

import { renderHook, waitFor } from '@testing-library/react-native';
import { useIdentifiedCatalog } from './useIdentifiedCatalog';
```

(`jest.requireActual` keeps the real `fallbackCatalog` — the hook uses it for the initial state. `requireActual` here does NOT touch SQLite: `fallbackCatalog` is pure.)

- `it('exposes the VAG fallback synchronously before hydrating (CA2)')`: `mockLoadCatalog.mockReturnValue(new Promise(() => {}));` -> `result.current.ready === false`, `result.current.source === 'fallback'`, `result.current.sensors` length 3.
- `it('hydrates with the service result and sets ready')`: `mockLoadCatalog.mockResolvedValue({ sensors: [identifiedFixture('PID', '0C')], source: 'discovery' });` -> `waitFor` `ready === true`; `source === 'discovery'`; `sensors[0].code === '0C'`.
- `it('keeps the fallback and sets ready if loading fails')`: `mockLoadCatalog.mockRejectedValue(new Error('boom'))` -> `waitFor` `ready === true`, `source === 'fallback'`, sensors length 3.
- `it('hydrates exactly once even if it re-renders')`: `mockLoadCatalog.mockResolvedValue({ sensors: [], source: 'discovery' })`... use `{ rerender }` and after `waitFor(ready)`, `rerender(undefined)`; `expect(mockLoadCatalog).toHaveBeenCalledTimes(1);` (note: the service with `sensors: []` does not occur in production — here it only counts calls).

### 8.3 `src/lib/sensor_display_catalog.test.ts` (UPDATED)

KEPT VERBATIM: the 4 legacy `getDisplayMeta` cases (IDE00193/IDE00201/IDE00202/IDE99999), `pinButtonState` (3 cases + PIN_LABELS), `MAX_WIDGETS is 3`, `DISPLAY_META has an entry for every catalog DID` (with legacy `ALL_DIDS`). UPDATED/ADDED:

- ADD `describe('getDisplayMeta — canonical refs (SPEC 0034)')`:
  - `it('resolves DID:0093 like IDE00193 but with did = the input ref')`: `const meta = getDisplayMeta('DID:0093');` -> `meta?.did === 'DID:0093'`, `meta?.name === 'Presión Refrigerante HVAC'`, `meta?.vizKind === 'gauge'`, `meta?.gaugeMax === 30`, `meta?.thresholds` `toHaveLength(3)`, `meta?.category === 'Climatización'`.
  - `it('resolves a standard PID from the 0032 catalog')`: `getDisplayMeta('PID:0C')` -> `{ did: 'PID:0C', name: 'Régimen motor', unit: 'rpm', kind: 'LINEAR', vizKind: 'gauge', min: 0, max: 16383.75, decimals: 0, gaugeMax: null, thresholds: null, category: 'Motor' }` (assert field by field or `toMatchObject`).
  - `it('returns undefined for refs outside the catalog')`: `getDisplayMeta('DID:ABCD')` and `getDisplayMeta('PID:ZZ')` -> undefined.
- `listCategories`: ADD `it('derives categories from mixed canonical refs')`: `listCategories(['PID:0C', 'PID:0D', 'DID:0093'])` -> `['Todos', 'Motor', 'Vehículo', 'Climatización']`. (The 2 legacy cases with `ALL_DIDS` are kept.)
- `filterByCategory`: legacy cases are kept; ADD `expect(filterByCategory(['PID:0C', 'PID:0D'], 'Motor')).toEqual(['PID:0C']);`
- ADD `describe('migrateStoredPin (RF4/CA4)')`:
  - `expect(migrateStoredPin('IDE00193')).toBe('DID:0093');` `expect(migrateStoredPin('IDE00201')).toBe('DID:0001');` `expect(migrateStoredPin('IDE00202')).toBe('DID:0002');`
  - `expect(migrateStoredPin('PID:0C')).toBe('PID:0C');`
  - `expect(migrateStoredPin('BOGUS')).toBe('BOGUS');`
- `normalizePinned` — UPDATE expectations (migrated output):
  - `normalizePinned(['IDE00193', 'BOGUS'])` -> `['DID:0093']`
  - `it('collapses the same sensor in legacy and canonical format (post-migration dedupe)')`: `normalizePinned(['IDE00193', 'DID:0093', 'IDE00201'])` -> `['DID:0093', 'DID:0001']`
  - cap: `normalizePinned(['IDE00193', 'IDE00201', 'IDE00202', 'PID:0C'])` -> `toHaveLength(MAX_WIDGETS)`
  - empty/bogus -> `[...DEFAULT_PINNED]` (kept, now canonical).
- `DEFAULT_PINNED` — UPDATE: `expect([...DEFAULT_PINNED]).toEqual(['DID:0093', 'DID:0001', 'DID:0002']);` (normative order 0032 §4).
- ADD `describe('defaultPinnedRefs (RF4)')` using `identifiedFixture`/`unknownFixture` (§8 helper):
  - identified `[identifiedFixture('PID','0C'), unknownFixture('PID','AB',[0x01]), identifiedFixture('PID','0D')]` -> `['PID:0C', 'PID:0D']` (unidentified ones do not count, order preserved).
  - more than 3 identified -> length `MAX_WIDGETS`.
  - `defaultPinnedRefs([])` -> `[...DEFAULT_PINNED]`.
- ADD `describe('sanitizePinned')`: `sanitizePinned(['BOGUS'])` -> `[]` (unlike normalizePinned, no fallback).

### 8.4 `src/services/widget_repository.test.ts` (UPDATED)

The EXISTING expo-sqlite mock and structure are kept. Changes:

- `it('reads DIDs ordered by position and normalizes them')` — UPDATE expectation: rows `[{ did: 'IDE00201' }, { did: 'IDE00193' }]` -> `expect(result).toEqual(['DID:0001', 'DID:0093']);` (RF4/CA4 migration; the SQL SELECT asserts are kept).
- ADD `it('persisted canonical refs pass as is')`: rows `[{ did: 'PID:0C' }]` -> `['PID:0C']`.
- `it('falls back to DEFAULT_PINNED and never rejects on a SQL failure')` — KEPT VERBATIM (stays green: the catch returns `[...DEFAULT_PINNED]`).
- `it('falls back to DEFAULT_PINNED when the persisted list is empty')` — KEPT (with empty pins the flow goes through `loadIdentifiedCatalog`: the discovery SELECT on the mock returns 0 rows -> `loadDiscoveryReport` null -> VAG fallback -> `defaultPinnedRefs` == `DEFAULT_PINNED`; update ONLY the case's comment).
- ADD `it('with no pins but with persisted discovery, the default is the vehicle's identified sensors (RF4)')`: queue 1st the empty pins SELECT and 2nd the discovery SELECT with rows `[{ kind: 'PID', id: '0C', status: 'SUPPORTED', payload_length: 2, sample_bytes: '[26,248]', nrc: null }, { kind: 'PID', id: 'AB', status: 'SUPPORTED', payload_length: 1, sample_bytes: '[1]', nrc: null }]` -> `await expect(loadPinnedWidgets()).resolves.toEqual(['PID:0C']);` (the unidentified one is not pinnable).
- `savePinnedWidgets` — 2 cases KEPT VERBATIM.

### 8.5 `src/screens/HomeScreen.test.tsx` (UPDATED)

Header mocks become (useConnection the same; hoisting note: the `let`s go BEFORE the `jest.mock`s, pattern already used in TelemetryAdvancedScreen.test):

```ts
const mockReconnect = jest.fn();
jest.mock('@/hooks/useConnection', () => ({
  useConnection: () => ({ error: null, reconnect: mockReconnect })
}));

const mockToggle = jest.fn();
let mockPinned: string[] = ['DID:0093', 'DID:0001', 'DID:0002'];
jest.mock('@/hooks/usePinnedWidgets', () => ({
  usePinnedWidgets: () => ({ pinned: mockPinned, toggle: mockToggle, ready: true })
}));

let mockReadings: Record<string, SensorReadingResponseDTO | null> = {};
jest.mock('@/hooks/useLiveReadings', () => ({
  useLiveReadings: () => mockReadings
}));

let mockCatalog: { sensors: readonly IdentifiedSensor[]; source: 'discovery' | 'fallback'; ready: boolean };
jest.mock('@/hooks/useIdentifiedCatalog', () => ({
  useIdentifiedCatalog: () => mockCatalog
}));
```

Imports: remove `SENSOR_CATALOG`; add `import { fallbackVagSensors } from '@/lib/identify_codes';` and `import type { IdentifiedSensor } from '@/lib/identify_codes';` and `import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';`. `beforeEach`/reset: `mockPinned = ['DID:0093', 'DID:0001', 'DID:0002']; mockReadings = {}; mockCatalog = { sensors: fallbackVagSensors(), source: 'fallback', ready: true };`

KEPT VERBATIM (stay green with these mocks): render without crash, AppHeader brand, scaffold colors, pill by state, health cards, reconnect CA6, disabled DTC, Devices/Settings/Logs/TelemetryAdvanced navigation via menu, alerts panel.

REMOVED: `renders the sensor menu items` and `navigates to Dashboard with the tapped sensor` (SensorMenu deleted; per-sensor navigation deferred to 0035). Update the header doc-comment (reference to SensorMenu) and the `OLD_SCAFFOLD_COLORS` note (the '#666' exclusion due to SensorMenu no longer applies; the list can stay the same).

UPDATED:
- `navigates to Diagnostic…` -> same flow and testID, ADD `expect(screen.getByText('Probar conexión')).toBeTruthy();` and `expect(screen.queryByText('Diagnóstico BLE (RF7)')).toBeNull();` (RF6).
- 0026 grid: canonical testIDs — `telemetry-widget-DID:0093`, `telemetry-widget-DID:0001`, `telemetry-widget-DID:0002`.

ADDED (`describe('sensor catalog on Home (SPEC 0034 RF3)')`):
- `it('shows the identified sensors counter and the discovery notice in fallback (CA2)')`: default fallback -> `screen.getByTestId('home-sensor-catalog')`; `screen.getByTestId('home-sensor-catalog-count').props.children` `toBe(3)`; `screen.getByTestId('home-discovery-notice')` truthy.
- `it('hides the notice when the catalog comes from a real discovery')`: `mockCatalog = { sensors: [identifiedFixture('PID', '0C')], source: 'discovery', ready: true };` -> `queryByTestId('home-discovery-notice')` null and count `toBe(1)`.
- `it('the prominent button navigates to TelemetryAdvanced')`: press `home-open-telemetry` -> `navigate('TelemetryAdvanced')`.
- `it('CA3: a pinned standard PID renders its widget with a live reading (mocked)')`: `mockPinned = ['PID:0C']; mockReadings = { 'PID:0C': { did: 'PID:0C', value: 1726, unit: 'rpm', withinRange: true, range: [0, 16383.75] } };` -> `const card = screen.getByTestId('telemetry-widget-PID:0C');` `expect(within(card).getByTestId('gauge')).toBeTruthy();` (import `within`; the value 1726 is the verified 0032/0033 oracle — the gauge Card shows the value via Gauge, the gauge testID + card present is enough).

### 8.6 `src/screens/TelemetryAdvancedScreen.test.tsx` (REWRITTEN — new whole file)

Header: mocks of `usePinnedWidgets` (with canonical `mockPinned` `['DID:0093', 'DID:0001', 'DID:0002']`), `useLiveReadings` (**stable-reference `mockReadings` object — keep the existing comment about the `[readings]` effect**, now initialized ONCE as `const mockReadings = {};`), and `useIdentifiedCatalog` (`let mockCatalog`, reset in `beforeEach` to `{ sensors: fallbackVagSensors(), source: 'fallback', ready: true }`). `identifiedFixture`/`unknownFixture` helpers (§8). `DISCOVERY_SENSORS` fixture for the CA1 case: `[identifiedFixture('PID', '0C'), identifiedFixture('PID', '0D'), identifiedFixture('DID', '0093'), unknownFixture('PID', 'AB', [0x01, 0x02])]`.

Normative cases:

- `it('CA2: without discovery lists the VAG fallback with the notice, without crashing')`: rows `adv-row-DID:0093`, `adv-row-DID:0001`, `adv-row-DID:0002` truthy; `adv-discovery-notice` truthy; `adv-unidentified-section` null.
- `it('CA1: with discovery lists identified ones with category and the unknown one as "Sin identificar"')`: `mockCatalog = { sensors: DISCOVERY_SENSORS, source: 'discovery', ready: true };` -> `adv-row-PID:0C` truthy with `adv-row-PID:0C-category` children `'Motor'`; `adv-row-PID:0D` truthy; `adv-row-DID:0093` truthy; `adv-unknown-PID-AB` truthy with `-label` children `'PID AB'`, `-payload` children `'01 02'`, `-status` children `'Sin identificar'`; `adv-discovery-notice` null. (NOT_SUPPORTED ones never reach the screen: `identifyCodes` filters them — covered in §8.1.)
- `it('chips derive from the catalog categories and filter rows (RF2)')`: with `DISCOVERY_SENSORS`: chips `adv-filter-Todos`, `adv-filter-Motor`, `adv-filter-Vehículo`, `adv-filter-Climatización` present; press `adv-filter-Motor` -> `adv-row-PID:0C` truthy, `queryByTestId('adv-row-PID:0D')` null, `queryByTestId('adv-row-DID:0093')` null.
- `it('the unidentified section is not affected by the category filter')`: after press `adv-filter-Motor`, `adv-unknown-PID-AB` is still truthy.
- `it('pinning an identified sensor calls toggle with its canonical ref (RF2/CA3-adj)')`: `mockCatalog` discovery, `mockPinned = ['DID:0093', 'DID:0001'];` press `adv-pin-PID:0C` -> `expect(mockToggle).toHaveBeenCalledWith('PID:0C');`
- `it('disables pinning on reaching the limit')`: `mockPinned = ['DID:0093', 'DID:0001', 'PID:0D'];` -> `adv-pin-PID:0C` `accessibilityState?.disabled === true`.
- `it('the unknown one offers neither viz nor pinning')`: `queryByTestId('adv-pin-PID:AB')` null, `queryByTestId('adv-viz-PID:AB')` null (note: the unknown's testID is `adv-unknown-PID-AB`, with a hyphen).
- `it('opens and closes the chart modal for a line sensor (VAG fallback: DID:0001)')`: press `adv-expand-DID:0001` -> `adv-chart-modal` truthy; press `adv-chart-close` -> null.
- `it('does not offer Ampliar for gauge/boolean')`: `queryByTestId('adv-expand-DID:0093')` null and `queryByTestId('adv-expand-DID:0002')` null.
- `it('unmounts cleanly with the modal open')`: same as the current case, with `adv-expand-DID:0001`.

### 8.7 Additive blocks

`src/lib/identify_codes.test.ts` — APPEND at the end (additive imports: `isIdentified`, `fallbackVagSensors`):

```ts
describe('fallbackVagSensors / isIdentified (SPEC 0034)', () => {
  it('synthesizes the VAG catalog as identified with no reading data', () => {
    const sensors = fallbackVagSensors();
    expect(sensors).toHaveLength(3);
    expect(sensors.map((s) => `${s.kind}:${s.code}`)).toEqual(['DID:0093', 'DID:0001', 'DID:0002']);
    expect(sensors.map((s) => s.label)).toEqual(['IDE0093', 'IDE0001', 'IDE0002']);
    for (const s of sensors) {
      expect(s.identified).toBe(true);
      expect(s.payloadLength).toBe(0);
      expect(s.sampleBytes).toEqual([]);
      expect(s.ecuAddress).toBe('7E0');
    }
    expect(sensors[0].definition.odxId).toBe('IDE00193');
  });

  it('isIdentified narrows the type', () => {
    const mixed: IdentifiedSensor[] = [...fallbackVagSensors()];
    const known = mixed.filter(isIdentified);
    expect(known).toHaveLength(3);
    expect(known[0].definition.name).toBe('Presión Refrigerante HVAC');
  });
});
```

(Mind the labels oracle: `syntheticLabel` uses the 4-char hex `code` -> `'IDE0093'`, NOT the odxId `'IDE00193'`. It is consistent with `codeLabel` from 0028 over scanner ids.)

`src/lib/discovered_code_view.test.ts` — APPEND at the end (additive import `sampleBytesHex`):

```ts
describe('sampleBytesHex (SPEC 0034)', () => {
  it('formats bytes as uppercase hex pairs separated by a space', () => {
    expect(sampleBytesHex([0x1a, 0xf8])).toBe('1A F8');
    expect(sampleBytesHex([0x05])).toBe('05');
  });

  it('returns the em dash for an empty payload', () => {
    expect(sampleBytesHex([])).toBe('—');
  });
});
```

`src/components/SensorMenu.test.tsx` — **DELETE the file** (the component disappears).

---

## 9. Test-by-test impact table (grep of ALL callers — lessons §35/§36/§44)

Modified symbols and their consumers verified on the real tree: `DEFAULT_PINNED`, `DISPLAY_META`, `normalizePinned`, `getDisplayMeta`, `SensorMenu`, `loadPinnedWidgets`, Home/Advanced screens, `identify_codes`, `discovered_code_view`, `discovery_runner`.

| Suite | Consumes | Verdict | Action |
|---|---|---|---|
| `screens/HomeScreen.test.tsx` | SensorMenu, SENSOR_CATALOG, grid with legacy DIDs, RF7 button | **RED by design** | UPDATE (§8.5, Tests) |
| `screens/TelemetryAdvancedScreen.test.tsx` | testIDs by legacy DID, static catalog | **RED by design** | REWRITE (§8.6, Tests) |
| `components/SensorMenu.test.tsx` | deleted component | **RED by design** | DELETE (Tests) |
| `lib/sensor_display_catalog.test.ts` | `DEFAULT_PINNED` with exact legacy values; `normalizePinned` without migration | **RED by design** (2 describes) | UPDATE (§8.3, Tests) |
| `services/widget_repository.test.ts` | un-migrated output of `loadPinnedWidgets` | **RED by design** (1 case) | UPDATE (§8.4, Tests) |
| `lib/identify_codes.test.ts` | module with ADDITIVE changes | GREEN | additive block (§8.7, Tests) |
| `lib/discovered_code_view.test.ts` | module with ADDITIVE changes | GREEN | additive block (§8.7, Tests) |
| `store/widget_store.test.ts` | SYMBOLIC `DEFAULT_PINNED` (`[...DEFAULT_PINNED]`) + `'IDE00193'` literals used as opaque keys (togglePin does not validate format) | **GREEN by design** | none |
| `hooks/usePinnedWidgets.test.tsx` | repository MOCKED; symbolic `DEFAULT_PINNED`; `'IDE00193'` as opaque toggle string | **GREEN by design** | none |
| `components/TelemetryWidgetGrid.test.tsx` | `getDisplayMeta` with legacy DIDs — legacy resolution is KEPT (§5.2 `definitionForRef`) | **GREEN by design** | none |
| `screens/DashboardScreen.test.tsx` | `readSensor`/`SENSOR_CATALOG` — RF5 DEFERRED, nothing touched | **GREEN by design** | none |
| `lib/sensor_catalog.test.ts` | module NOT touched | GREEN | none |
| `navigation/RootNavigator.test.tsx` | imports screens without mounting them (Screen mock -> null) | **GREEN by design** | none |
| `screens/SettingsScreen.test.tsx` | modules NOT touched (`discovery_runner` only gains an export) | GREEN | none |
| `hooks/useLiveReadings.test.ts` / `.refs.test.ts` | hook NOT touched | GREEN | none |
| `services/sensor_reader.test.ts` / `read_code.test.ts` / `discovery_runner.test.ts` / `discovery_repository.test.ts` | modules NOT touched / additive export | GREEN | none |
| rest of the mobile suite (storage, device, logger, BLE, viz components, tokens, 0032/0033) | no intersection | GREEN | none |
| `packages/backend` | `shared` is NOT touched in 0034 | GREEN | no mandatory run required (optionally cheap) |

**Hard rule**: any red outside the 5 suites marked "RED by design" is a contract deviation (by Dev or Tests), not a "legacy test to update".

---

## 10. RF6 — Block for the Docs Agent (NOT Dev/Tests)

The orchestrator verifies each point with real grep/reading (rule §22/§23; in `index.html` prose with tags ALWAYS escaped `&lt;tag&gt;`):

1. **`CLAUDE.md` §1** — replace the `**Purpose**: ...` line with:
   > **Purpose**: Native Android app for generic telemetry and diagnostics of any OBD-II vehicle: it discovers on-device the PIDs/DIDs the ECU supports, identifies them against a bundled offline catalog (SAE J1979 + OEM-curated entries) and shows live telemetry of the identified sensors — no deployed backend, no web dashboard. VAG (Seat Ibiza 6F) is the first vehicle with a curated catalog, not the product's target. See "Pivot to exclusive Android APK" above.

   And in `**Supported Vehicles**`, replace the 3 bullets with:
   > - Any OBD-II vehicle (standard SAE J1979 PIDs via on-device auto-discovery)
   > - VAG (Volkswagen Group) — initial curated catalog (Seat Ibiza 6F, MQB A0)
   > - Extensible to other OEMs (JSON entries of the bundled catalog, SPEC 0032)
2. **`README.md`** — replace the paragraph on line 3 (`Android app for reading vehicle data...`) with:
   > Android app for generic vehicle telemetry and diagnostics over OBD II/UDS, directly from the phone/tablet via BLE — no backend deployment, no web dashboard. The app auto-discovers the PIDs/DIDs the car supports, identifies them against a bundled offline catalog (SAE J1979 standard PIDs + OEM-curated entries) and renders live telemetry for any identified sensor. VAG (Seat Ibiza 6F) is the first curated vehicle, not the product's target. See [specs/ANDROID_MOBILE_ROADMAP.md](specs/ANDROID_MOBILE_ROADMAP.md) for the current direction (decided 2026-07-21).

   And in "Features (MVP)": the bullet `HVAC diagnostics (decision tree)` becomes `Catalog-driven telemetry UI (auto-discovered sensors; HVAC as first curated set)`.
3. **`docs/index.html`** — (a) line ~379: `<p>Plataforma universal de diagnóstico OBD II para vehículos</p>` -> `<p>Telemetry and diagnostics of any vehicle via OBD II auto-discovery</p>`; (b) the intro paragraph (~448-449) becomes: "**DeepDeepCar** is an Android telemetry and diagnostics app for any OBD II vehicle: it discovers on the device itself the codes the ECU supports, identifies them against an offline catalog (SAE J1979 + manufacturer-curated) and shows their live readings via Bluetooth (Vgate iCar Pro). VAG / Seat Ibiza 6F is the first curated vehicle, not the limit of the product."; (c) section/row of SPEC 0034 per the Docs rules (this SPEC redefines the product and brings a new flow -> deserves its own section + nav). Verification in a real browser (rule §23).
4. **Standard Docs bookkeeping**: mark `[x]` ONLY RF/CA verified by tests (RF1-RF4, RF6-docs, CA1-CA5); **CA6 and CA7 stay `[ ]` with note "manual user verification"** (rule §32, no alternative narratives); RF5 noted as DEFERRED to SPEC 0035 per the Scope reconciliation; per-source stats passed by the orchestrator (rule §26/§36: real `jest --coverage`, rollup fields of `PROJECT_METADATA.json` propagated and verified programmatically).

---

## 11. Orchestrator steps

1. **Before launching agents**: add to SPEC 0034 the section `## Scope reconciliation` (§0.1: RF5 + the Dashboard clause of CA6 -> SPEC 0035) and **confirm it with the user** (CLAUDE.md §4.2 pattern). Create `specs/backlog/0035_FEATURE_GenericSensorDashboard.md` (Dashboard accepts a generic `kind`+`code` ref via typed navigation, heuristic §0.5, `useSensorHistory` by ref, update of `DashboardScreen.test.tsx` and `navigation/types.ts`).
2. Launch **Tests (§8) and Dev (§5-§7) IN PARALLEL** with this contract verbatim. Hard reminders: Tests writes against the contract (not against green code) and is the ONLY one that touches/deletes `*.test.*`; Dev is the only one that touches production and deletes `SensorMenu.tsx`; NOBODY commits (sub-agent rule, LESSONS §33).
3. **Orchestrator's own verification**: `cd packages/mobile && ../../node_modules/.bin/jest.cmd --silent` + mobile typecheck (`npx tsc --noEmit`). Backend optional (shared intact). Then `jest --coverage` for the Docs metrics (rule §26).
4. **Review** pointed at: (a) hook wiring — single hydration, `useMemo` over `sensors`, history effect without a loop (R1, lesson §12); (b) correct pin migration and write-through re-persisting canonical; (c) ZERO simulated readings in the fallback (identities without values); (d) no dangling imports of `SensorMenu`/`SENSOR_CATALOG` in Home; (e) no test outside the 5 "RED by design" suites modified.
5. **Docs** with block §10 + checklist with evidence; the orchestrator verifies with `git diff`/grep before committing (rules §22/§26/§36).
6. CA6/CA7 stay `[ ]` (manual, user, with hardware/device); they share the pending car session with 0024 RF7 and 0033 CA6. No prebuild/APK in this cycle (zero native changes).
