# CONTRATO DE DISEÑO — SPEC 0034: UI de telemetría dirigida por el catálogo descubierto + redefinición de identidad

**Agente**: Arquitecto · **Fecha**: 2026-07-22 · **Consumidores**: Agente Tests y Agente Dev EN PARALELO sobre ficheros disjuntos (`*.test.ts*` es SOLO de Tests; producción es SOLO de Dev). Firmas, nombres, testIDs, textos de UI y formas de datos son NORMATIVOS. RF6 (docs de identidad) es un bloque para el Agente Docs (§10), NO de Dev/Tests salvo el rename del botón de Home (código, Dev).

---

## 0. Resumen y decisiones clave

1. **VEREDICTO DE TAMAÑO — M-alto rozando L → SE APLICA EL CORTE que la propia SPEC prevé: RF5 (Dashboard genérico) SE DIFIERE a SPEC 0035.** Justificación: esta SPEC ya toca las 2 pantallas con más tests preexistentes del proyecto, reescribe la capa de pins (formato persistido + default) e introduce hook+servicio nuevos; añadir además la generalización de `DashboardScreen` + `navigation/types.ts` + `DashboardScreen.test.tsx` (3 suites de 12 casos) supera el rango M. El corte es limpio porque RF3 tiene la alternativa prevista ("acceso destacado a la vista avanzada"): la Home deja de navegar por-sensor al Dashboard; el Dashboard conserva su contrato `{ sensor: SensorCatalogEntry }` VAG intacto hasta 0035. **Quedan FUERA de este ciclo**: RF5 completo, `DashboardScreen.tsx`, `navigation/types.ts`, `DashboardScreen.test.tsx`, y la cláusula de CA6 "y el Dashboard de uno de ellos rinde con valores plausibles" (pasa a 0035). **Quedan DENTRO**: RF1, RF2, RF3, RF4, RF6, CA1-CA5, CA6 (solo la parte Home/telemetría en vivo), CA7. El orquestador añade la sección `## Reconciliación de alcance` a la SPEC y **lo confirma con el usuario** (CLAUDE.md §4.2) antes de cerrar; crea `specs/backlog/0035_FEATURE_GenericSensorDashboard.md` con lo diferido.
2. **Clave de UI canónica = ref `'PID:0C'` / `'DID:0093'`** (== `sensorKey` de 0032 == `refKey` de 0033) **en TODA la capa de telemetría post-0034**: pins persistidos, store, grid, vista avanzada, `useLiveReadings`. Los DIDs legados `'IDE00193'` se **migran al cargar** (`migrateStoredPin`, §5.3) — CA4: pins antiguos sobreviven convertidos a su ref canónica y siguen renderizando (transporte byte-idéntico: `readCodeByRef('DID:0093')` → `handler.readDataByIdentifier('IDE00193')`, contrato 0033 §0.1).
3. **RF1 en dos capas**: servicio sin React `loadIdentifiedCatalog()` (`services/identified_catalog.ts`, §6.1) = `loadDiscoveryReport(LOCAL_VEHICLE_ID, '7E0')` × `identifyCodes()` (0032); y hook `useIdentifiedCatalog()` (§6.2) con **estado inicial síncrono = fallback VAG** (pantallas jamás vacías, ni siquiera antes de `ready` — CA2). Fallback también cuando el descubrimiento existe pero no tiene ningún SUPPORTED (regla no-pantalla-vacía). El fallback son **identidades** del catálogo curado, NUNCA lecturas simuladas (regla 0025): `payloadLength: 0`, `sampleBytes: []`, sin valores.
4. **`getDisplayMeta` se generaliza a TODO el catálogo 0032 (21 entradas)** aceptando ref canónica Y odxId legado (§5.2). Consecuencia clave: `TelemetryWidgetGrid`/`TelemetryWidgetCard`/`usePinnedWidgets`/`useLiveReadings`/`widget_store` **NO SE TOCAN** — CA3 (anclar `'PID:0C'` y verlo vivo en la Home) sale gratis de la generalización de la lib.
5. **Heurística de render por defecto (decisión delegada, rige también para 0035)**: el `vizKind` viene SIEMPRE de la `SensorDefinition` del catálogo 0032 (curado por entrada; convención de autoría: `line` por defecto, `gauge` para magnitudes con min/max acotados-significativos, `boolean` para BITFIELD). Extras no modelados (`gaugeMax`, `thresholds`): `PRESENTATION_EXTRAS` curado (hoy solo IDE00193); sin entrada → `gaugeMax: null` (el Gauge cae a `meta.max`, ya implementado en `TelemetryWidgetCard:31`) y `thresholds: null`. Sensores **sin identificar → no renderizables** (sin fórmula no hay valor que trazar): no anclables, sin viz; se listan con etiqueta técnica + payload hex + chip "Sin identificar" (RF2).
6. **RF4 default de pins**: `DEFAULT_PINNED` pasa a las refs canónicas VAG `['DID:0093','DID:0001','DID:0002']` (fallback estático síncrono del store). El default **del vehículo** (primeros `MAX_WIDGETS` identificados-con-fórmula del descubrimiento) se resuelve en `loadPinnedWidgets()` cuando no hay pins válidos persistidos (§6.4 + `defaultPinnedRefs`, §5.3). `MAX_WIDGETS = 3` se conserva. Sin cambio de esquema SQLite (la columna `did` guarda ahora refs; el nombre de columna se conserva).
7. **RF3 composición de Home**: el bloque `<SensorMenu .../>` se sustituye por el panel "Sensores del vehículo" (contador de identificados + aviso de descubrimiento en fallback + botón destacado a `TelemetryAdvanced`, §7.1). **`SensorMenu.tsx` y `SensorMenu.test.tsx` SE BORRAN** (quedaban sin consumidor — verificado por grep: solo HomeScreen lo importaba). El botón `home-diagnostic-button` se renombra a **"Probar conexión"** (mismo testID, misma navegación a `Diagnostic`).
8. **Grep de afectados (§35/§36/§44) completo en §9**: 5 ficheros de test se actualizan/borran EN ESTE CICLO (todos asignados al Agente Tests); 12+ suites que tocan los mismos símbolos quedan verdes POR DISEÑO (tabla test-a-test con el porqué).
9. **Cero dependencias nuevas. Cero cambios nativos** (nada de app.json/eas.json/gradle → sin prebuild/APK en el ciclo headless). CA6/CA7 quedan `[ ]` (verificación manual del usuario).
10. **Oráculos**: esta SPEC no introduce aritmética nueva — nombres/unidades/rangos citados provienen del catálogo 0032 verificado programáticamente (contrato 0032 §5) y el mapeo `IDE00193→DID:0093 / IDE00201→DID:0001 / IDE00202→DID:0002` es el `vag_did_catalog.json` normativo (0032 §4, coherente con `defaultDidMap()` de `did_codec.ts`). El único formato nuevo (`sampleBytesHex`) tiene casos triviales especificados (§8.7).

---

## 1. Ficheros

| Fichero (bajo `E:\Code\Coche\`) | Acción | Agente |
|---|---|---|
| `packages/mobile/src/core/value_objects/sensor_definition.ts` | MODIFICADO (añade `parseSensorKey`, §5.1) | Dev |
| `packages/mobile/src/lib/identify_codes.ts` | MODIFICADO (añade `isIdentified`, `fallbackVagSensors`, §5.4) | Dev |
| `packages/mobile/src/lib/discovered_code_view.ts` | MODIFICADO (añade `sampleBytesHex`, §5.5) | Dev |
| `packages/mobile/src/lib/sensor_display_catalog.ts` | REESCRITO (fichero íntegro §5.2-5.3) | Dev |
| `packages/mobile/src/services/identified_catalog.ts` | NUEVO (§6.1) | Dev |
| `packages/mobile/src/hooks/useIdentifiedCatalog.ts` | NUEVO (§6.2) | Dev |
| `packages/mobile/src/services/discovery_runner.ts` | MODIFICADO (exporta `DEFAULT_ECU_ADDRESS`, §6.3) | Dev |
| `packages/mobile/src/services/widget_repository.ts` | MODIFICADO (`loadPinnedWidgets`, §6.4) | Dev |
| `packages/mobile/src/screens/HomeScreen.tsx` | MODIFICADO (§7.1) | Dev |
| `packages/mobile/src/screens/TelemetryAdvancedScreen.tsx` | REESCRITO (fichero íntegro §7.2) | Dev |
| `packages/mobile/src/components/SensorMenu.tsx` | **BORRADO** | Dev |
| `packages/mobile/src/services/identified_catalog.test.ts` | NUEVO (§8.1) | Tests |
| `packages/mobile/src/hooks/useIdentifiedCatalog.test.ts` | NUEVO (§8.2) | Tests |
| `packages/mobile/src/lib/sensor_display_catalog.test.ts` | ACTUALIZADO (§8.3) | Tests |
| `packages/mobile/src/services/widget_repository.test.ts` | ACTUALIZADO (§8.4) | Tests |
| `packages/mobile/src/screens/HomeScreen.test.tsx` | ACTUALIZADO (§8.5) | Tests |
| `packages/mobile/src/screens/TelemetryAdvancedScreen.test.tsx` | REESCRITO (§8.6) | Tests |
| `packages/mobile/src/lib/identify_codes.test.ts` | ACTUALIZADO (bloque aditivo §8.7) | Tests |
| `packages/mobile/src/lib/discovered_code_view.test.ts` | ACTUALIZADO (bloque aditivo §8.7) | Tests |
| `packages/mobile/src/components/SensorMenu.test.tsx` | **BORRADO** | Tests |
| `CLAUDE.md`, `README.md`, `docs/index.html` | MODIFICADOS (RF6, bloque §10) | Docs |

**NO SE TOCAN** (producción): `DashboardScreen.tsx`, `navigation/types.ts` (RF5 diferido), `TelemetryWidgetGrid.tsx`, `TelemetryWidgetCard.tsx`, `usePinnedWidgets.ts`, `useLiveReadings.ts`, `widget_store.ts`, `sensor_catalog.ts`, `sensor_reader.ts`, `discovery_repository.ts`, `SettingsScreen.tsx`, `db/schema.ts` (la tabla `pinned_widgets` y su columna `did` se conservan tal cual), catálogos/loaders 0032, nada de `packages/backend` ni `packages/shared`. **NO SE TOCA ningún test no listado arriba** (tabla completa en §9).

---

## 2. Decisiones delegadas — respuesta explícita

- **Composición de Home (RF3)**: shell Revlink 0025 INTACTO (AppHeader + VehicleInfoCard + TelemetryWidgetGrid + health cards + quick actions + alertas); el `SensorMenu` se sustituye por el panel `home-sensor-catalog` (§7.1) con acceso destacado a la vista avanzada. Botón "Diagnóstico BLE (RF7)" → texto "Probar conexión", mismo `home-diagnostic-button` y `navigate('Diagnostic')`.
- **Heurística de render (RF5-parcial vigente para RF2/RF4)**: §0.5.
- **Migración de pins (RF4)**: formato REAL persistido verificado por grep: la tabla `pinned_widgets(did, position)` guarda los strings crudos que la UI ancla — hoy DIDs ODX `'IDE00193'/'IDE00201'/'IDE00202'` (sembrados por `DEFAULT_PINNED` pre-0034 y por `savePinnedWidgets` write-through). Migración: **al cargar**, `migrateStoredPin` mapea odxId→ref canónica vía `loadVagCatalog()` (`'IDE00193'→'DID:0093'`, `'IDE00201'→'DID:0001'`, `'IDE00202'→'DID:0002'`); refs canónicas pasan tal cual; strings desconocidos se conservan y los filtra `sanitizePinned` (→ si todo queda inválido, default del vehículo). El primer `toggle` tras hidratar re-persiste ya en formato canónico (write-through existente, sin código extra).
- **Tamaño/corte**: §0.1.

---

## 3. Riesgos y mitigaciones (aplicadas de entrada, lección §4)

- **R1 — Bucle de renders en la vista avanzada** (el `useEffect` de historia depende de `readings`): `identifiedRefs` y `unidentified` van en `useMemo` sobre `sensors` (identidad estable: el hook hace UN `setState` al hidratar); el patrón de efecto es el mismo ya validado en 0026. Review debe verificarlo explícitamente (lección §12).
- **R2 — `act()` warnings / SQLite real en tests de pantalla**: `useIdentifiedCatalog` se MOCKEA en `HomeScreen.test`/`TelemetryAdvancedScreen.test` (igual que ya se mockean `usePinnedWidgets`/`useLiveReadings`); su comportamiento real se cubre en §8.1/§8.2.
- **R3 — Cadena de imports pesada en tests node** (`identified_catalog` → `discovery_runner` → `sensor_reader`/zustand): verificada — `VgateStack`/`DiscoveryReport`/`DidScanProgress` se usan solo en posición de tipo (ts-jest los elide) y el resto de la cadena ya carga en `SettingsScreen.test`/`widget_repository.test`. Si aun así apareciera un import RN inesperado, la mitigación autorizada es mover `LOCAL_VEHICLE_ID`/`DEFAULT_ECU_ADDRESS` a `services/identified_catalog.ts` y re-exportarlos desde `discovery_runner` — NUNCA mockear por silenciar.
- **R4 — testIDs con `:`** (`telemetry-widget-DID:0093`): React Native acepta cualquier string como testID y las queries de RTL son por igualdad/regex — el regex existente de `TelemetryWidgetGrid.test` (`/^telemetry-widget-(?!empty|grid)/`) sigue funcionando. Sin cambios.
- **R5 — Flash de catálogo VAG antes de hidratar** (estado inicial fallback → swap a discovery tras cargar): aceptado y documentado — es el precio de CA2 (nunca vacío); el swap es un único re-render. CA7 (manual) lo valida visualmente.
- **R6 — Doble formato en la misma lista** (pins `'IDE00193'` y `'DID:0093'` conviviendo): `sanitizePinned` migra ANTES de dedupe → colapsan en una sola ref. Test dedicado §8.3.
- **R7 — `refs.join(',')` de `useLiveReadings`**: las refs canónicas no contienen comas — invariante del formato (`^(PID|DID):[0-9A-F]+$`). Sin cambios en el hook.

---

## 4. (reservado — sin tipos compartidos nuevos fuera de los ficheros de abajo)

---

## 5. Lib pura — código normativo

### 5.1 `core/value_objects/sensor_definition.ts` — AÑADIR al final (nada existente se toca)

```ts
const SENSOR_KEY_PATTERN = /^(PID|DID):([0-9A-F]+)$/;

/**
 * Inversa de sensorKey (SPEC 0034): 'PID:0C' → { kind: 'PID', code: '0C' };
 * cualquier otro string (p. ej. el odxId legado 'IDE00193') → null.
 * Nota: duplica deliberadamente el patrón de parseRefString (sensor_reader,
 * 0033) para no invertir la dependencia core←services; mantener en sync.
 */
export function parseSensorKey(key: string): { kind: CodeKind; code: string } | null {
  const match = SENSOR_KEY_PATTERN.exec(key);
  if (!match) {
    return null;
  }
  return { kind: match[1] === 'PID' ? 'PID' : 'DID', code: match[2] };
}
```

### 5.2-5.3 `lib/sensor_display_catalog.ts` — FICHERO ÍNTEGRO RESULTANTE

```ts
import type { SensorCatalogEntry } from '@/lib/sensor_catalog';
import { loadVagCatalog, catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import type { SensorDefinition } from '@/core/value_objects/sensor_definition';
import { parseSensorKey, sensorKey } from '@/core/value_objects/sensor_definition';
import type { CodeKind } from '@/core/value_objects/discovered_code';

/**
 * Metadatos de PRESENTACIÓN por ref canónica ('PID:0C'/'DID:0093') u odxId
 * legado ('IDE00193'), resueltos sobre TODO el catálogo 0032 (SPEC 0034, RF2/
 * RF4). Heurística de render: vizKind SIEMPRE viene de la SensorDefinition
 * curada; extras no modelados (gaugeMax/thresholds) desde PRESENTATION_EXTRAS;
 * sin extras → gaugeMax null (el Gauge cae a meta.max) y thresholds null.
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
  gaugeMax: number | null; // techo del gauge; null para line/boolean
  thresholds: readonly GaugeThreshold[] | null;
}

export interface ResolvedDisplayMeta extends DisplayMeta, SensorCatalogEntry {} // + did/name/unit/kind/min/max

export const MAX_WIDGETS = 3;

/** Refs canónicas del catálogo VAG curado, en orden de fichero (0032 §4). */
const VAG_REFS: readonly string[] = loadVagCatalog().map((d) => sensorKey(d.kind, d.code));

/** Fallback estático síncrono (sin descubrimiento): los 3 HVAC VAG como refs canónicas (RF4). */
export const DEFAULT_PINNED: readonly string[] = VAG_REFS.slice(0, MAX_WIDGETS);

/**
 * Extras de presentación aún no modelados en SensorDefinition (techo de gauge
 * y umbrales), claveados por odxId (entradas VAG) o ref canónica (resto).
 * Valores idénticos a los del hardcode previo a SPEC 0032.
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

/** Registro legado por odxId (retro-compat 0026; lo assertan los tests de 0026). Idéntico a pre-0034. */
export const DISPLAY_META: Readonly<Record<string, DisplayMeta>> = Object.fromEntries(
  loadVagCatalog().map((def): [string, DisplayMeta] => [def.odxId ?? def.code, toDisplayMeta(def)])
);

/** Resuelve la SensorDefinition detrás de una ref canónica o de un odxId legado. */
function definitionForRef(ref: string): SensorDefinition | undefined {
  if (parseSensorKey(ref)) {
    return catalogIndex().get(ref);
  }
  return loadVagCatalog().find((d) => d.odxId === ref);
}

/**
 * ref/odxId → dominio + presentación sobre TODO el catálogo 0032 (21 entradas).
 * undefined si no hay entrada (p. ej. un código SUPPORTED sin identificar: sin
 * fórmula no hay render — no anclable, RF2). `did` del resultado = el ref de
 * entrada (clave de UI del llamador), NO se normaliza.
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

/** Etiqueta de la categoría "todas". */
export const ALL_CATEGORY = 'Todos';

/** ['Todos', ...categorías presentes en orden de aparición]. OCP: derivado del catálogo. */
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

/** Refs que pasan el filtro. ALL_CATEGORY → todas. Función pura (CA7 0026). */
export function filterByCategory(refs: readonly string[], category: string): string[] {
  if (category === ALL_CATEGORY) {
    return [...refs];
  }
  return refs.filter((r) => getDisplayMeta(r)?.category === category);
}

/** Estado del botón anclar. (portado de telemetry_advanced.js) */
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
 * Migración RF4/CA4: un odxId persistido pre-0034 ('IDE00193') → su ref
 * canónica ('DID:0093'); una ref canónica pasa tal cual; un string desconocido
 * se devuelve sin cambios (lo filtrará sanitizePinned).
 */
export function migrateStoredPin(stored: string): string {
  if (parseSensorKey(stored)) {
    return stored;
  }
  const def = loadVagCatalog().find((d) => d.odxId === stored);
  return def ? sensorKey(def.kind, def.code) : stored;
}

/** Migra + dedup + filtra a refs renderizables + cap a MAX_WIDGETS. PUEDE devolver vacía (el fallback lo pone el llamador). */
export function sanitizePinned(stored: readonly string[]): string[] {
  const migrated = stored.map(migrateStoredPin);
  return [...new Set(migrated)].filter((r) => getDisplayMeta(r) !== undefined).slice(0, MAX_WIDGETS);
}

/** normalizePinned de 0026, generalizado: nunca vacía → DEFAULT_PINNED. */
export function normalizePinned(stored: readonly string[]): string[] {
  const valid = sanitizePinned(stored);
  return valid.length ? valid : [...DEFAULT_PINNED];
}

/** Forma mínima que necesita el default de pins (IdentifiedSensor es estructuralmente asignable). */
export interface PinCandidate {
  readonly identified: boolean;
  readonly kind: CodeKind;
  readonly code: string;
}

/** RF4: default del vehículo = primeros MAX_WIDGETS identificados-con-fórmula; sin identificados → VAG. */
export function defaultPinnedRefs(sensors: readonly PinCandidate[]): string[] {
  const refs = sensors
    .filter((s) => s.identified)
    .map((s) => sensorKey(s.kind, s.code))
    .slice(0, MAX_WIDGETS);
  return refs.length ? refs : [...DEFAULT_PINNED];
}
```

### 5.4 `lib/identify_codes.ts` — AÑADIR (import `loadVagCatalog` a la cabecera; nada existente se toca)

```ts
/** Type guard para narrowing en pantallas (SPEC 0034). */
export function isIdentified(s: IdentifiedSensor): s is IdentifiedKnownSensor {
  return s.identified;
}

/** Etiqueta técnica sin DiscoveredCode (mismo formato que codeLabel: 'PID 0C' / 'IDE0093'). */
function syntheticLabel(kind: CodeKind, code: string): string {
  return kind === 'PID' ? `PID ${code}` : `IDE${code}`;
}

/**
 * Fallback de RF1 (SPEC 0034): el catálogo VAG curado como sensores
 * identificados sintéticos cuando no hay descubrimiento persistido.
 * Identidades, no lecturas: payloadLength 0 y sampleBytes [] — el catálogo
 * curado NUNCA inventa datos (regla 0025).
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

### 5.5 `lib/discovered_code_view.ts` — AÑADIR al final (nada existente se toca)

```ts
/** Payload muestreado → hex legible: [0x1A, 0xF8] → '1A F8'; vacío → '—' (SPEC 0034, RF2). */
export function sampleBytesHex(bytes: readonly number[]): string {
  if (bytes.length === 0) {
    return '—';
  }
  return bytes.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
}
```

---

## 6. Servicios y hooks — código normativo

### 6.1 `services/identified_catalog.ts` (NUEVO — fichero íntegro)

```ts
import { loadDiscoveryReport } from '@/services/discovery_repository';
import { LOCAL_VEHICLE_ID, DEFAULT_ECU_ADDRESS } from '@/services/discovery_runner';
import { identifyCodes, fallbackVagSensors } from '@/lib/identify_codes';
import type { IdentifiedSensor } from '@/lib/identify_codes';

/** Origen de la lista de sensores expuesta a la UI (RF1). */
export type CatalogSource = 'discovery' | 'fallback';

export interface IdentifiedCatalogResult {
  readonly sensors: readonly IdentifiedSensor[];
  readonly source: CatalogSource;
}

/** Fallback síncrono (CA2): identidades del catálogo VAG curado — pantallas nunca vacías. */
export function fallbackCatalog(): IdentifiedCatalogResult {
  return { sensors: fallbackVagSensors(DEFAULT_ECU_ADDRESS), source: 'fallback' };
}

/**
 * RF1, núcleo sin React: DiscoveredCode persistidos (SQLite, par vehículo/ECU
 * único de la app) × identifyCodes (0032). Sin descubrimiento, sin ningún
 * SUPPORTED, o ante error → fallback VAG. Nunca lanza (patrón
 * loadPinnedWidgets: resiliencia por degradación, no por excepción).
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
    // resiliente: cae al fallback
  }
  return fallbackCatalog();
}
```

### 6.2 `hooks/useIdentifiedCatalog.ts` (NUEVO — fichero íntegro)

```ts
import { useEffect, useRef, useState } from 'react';
import { loadIdentifiedCatalog, fallbackCatalog } from '@/services/identified_catalog';
import type { CatalogSource } from '@/services/identified_catalog';
import type { IdentifiedSensor } from '@/lib/identify_codes';

/** Estado expuesto por useIdentifiedCatalog (RF1). */
export interface UseIdentifiedCatalog {
  sensors: readonly IdentifiedSensor[];
  source: CatalogSource;
  ready: boolean;
}

/**
 * RF1: fuente de datos unificada de las pantallas de telemetría. Hidrata UNA
 * vez al montar (patrón usePinnedWidgets); estado inicial = fallback VAG
 * síncrono, así ninguna pantalla queda vacía ni antes de ready (CA2).
 * Resiliente: un fallo de carga conserva el fallback y marca ready.
 */
export function useIdentifiedCatalog(): UseIdentifiedCatalog {
  const [state, setState] = useState<UseIdentifiedCatalog>(() => ({ ...fallbackCatalog(), ready: false }));
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return; // hidratar exactamente una vez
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

### 6.3 `services/discovery_runner.ts` — AÑADIR junto a `LOCAL_VEHICLE_ID` (nada más se toca)

```ts
/** ECU objetivo por defecto de la app mono-vehículo (misma constante que usa CodeDiscoveryService). */
export const DEFAULT_ECU_ADDRESS = '7E0';
```

### 6.4 `services/widget_repository.ts` — `loadPinnedWidgets` REESCRITA (imports y `savePinnedWidgets` + `logWidgetError` + `PinnedRow` se conservan; los imports pasan a)

```ts
import { execAsync, initConnectionTables } from '@/db/database';
import { PINNED_WIDGETS_TABLE } from '@/db/schema';
import { DEFAULT_PINNED, sanitizePinned, defaultPinnedRefs } from '@/lib/sensor_display_catalog';
import { loadIdentifiedCatalog } from '@/services/identified_catalog';
import { logWarn } from '@/lib/logger';
```

```ts
/**
 * Lee los pins (ORDER BY position), migra el formato legado 'IDE00193' →
 * 'DID:0093' (RF4/CA4) y filtra a refs renderizables. Sin pins válidos →
 * default del vehículo (primeros identificados del descubrimiento; VAG si no
 * hay). Error → DEFAULT_PINNED. Nunca lanza.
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

`savePinnedWidgets` VERBATIM sin cambios (persiste lo que llegue; tras la hidratación el store ya contiene refs canónicas, así que el write-through re-persiste migrado sin código extra).

---

## 7. Pantallas — código normativo

### 7.1 `screens/HomeScreen.tsx` — diff normativo

**Imports**: ELIMINAR `SensorMenu` y `SENSOR_CATALOG`/`SensorCatalogEntry`; AÑADIR:

```ts
import { useIdentifiedCatalog } from '@/hooks/useIdentifiedCatalog';
import { isIdentified } from '@/lib/identify_codes';
```

**Cuerpo del componente**: ELIMINAR `handleSelect`; AÑADIR tras `const readings = useLiveReadings(pinned);`:

```ts
const { sensors, source } = useIdentifiedCatalog();
const identifiedCount = sensors.filter(isIdentified).length;
```

**JSX**: el bloque `<SensorMenu sensors={SENSOR_CATALOG} onSelect={handleSelect} />` se SUSTITUYE por:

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

**Botón de diagnóstico** (RF6, mismo testID y navegación): el texto `Diagnóstico BLE (RF7)` pasa a `Probar conexión`.

**Estilos**: AÑADIR a `styles` (el resto verbatim):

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

Doc-comment del componente: actualizar la mención "SensorMenu (SPEC 0008)" a "panel de catálogo de sensores (SPEC 0034)".

### 7.2 `screens/TelemetryAdvancedScreen.tsx` — FICHERO ÍNTEGRO RESULTANTE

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

/** Chip de filtro por categoría. */
function FilterChip({ cat, active, onPress }: { cat: string; active: boolean; onPress: () => void }): React.JSX.Element {
  return (
    <Pressable testID={`adv-filter-${cat}`} accessibilityRole="button" onPress={onPress} style={[styles.chip, active && styles.chipActive]}>
      <Text style={[styles.chipLabel, active && styles.chipLabelActive]}>{cat}</Text>
    </Pressable>
  );
}

/** Fila de un código SUPPORTED sin entrada de catálogo (RF2): etiqueta + payload + chip. Sin viz ni anclaje. */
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
 * Vista avanzada catálogo-dirigida (SPEC 0034, RF2): lista los sensores del
 * vehículo (useIdentifiedCatalog: descubrimiento persistido × catálogo 0032,
 * fallback VAG con aviso) + chips de filtro por categoría + anclar/desanclar
 * por fila (refs canónicas, mismo estado que Home) + modal de gráfica para
 * vizKind 'line' + sección de códigos sin identificar. `_props` opcional →
 * montable en tests sin navegador.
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

**Estilos**: los actuales VERBATIM, AÑADIENDO:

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

(`colors.warn` existe en tokens — lo usa `SettingsScreen.statusChipColor`.)

---

## 8. Especificación EXACTA de tests (Agente Tests)

Reglas TS-estrictas (lección §37): cero `any` implícito; fixtures `DiscoveredCode` SIEMPRE vía `DiscoveredCode.create` (SUPPORTED exige `payloadLength`+`sampleBytes` coherentes; LOCKED/NEGATIVE exigen `nrc`); `DiscoveryReport` vía `DiscoveryReport.create`. Pantallas con `@testing-library/react-native`. **Helper de fixture compartido normativo** (repetir por fichero, no crear módulo compartido):

```ts
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import type { IdentifiedKnownSensor, UnidentifiedSensor, IdentifiedSensor } from '@/lib/identify_codes';
import type { CodeKind } from '@/core/value_objects/discovered_code';

function identifiedFixture(kind: CodeKind, code: string): IdentifiedKnownSensor {
  const definition = catalogIndex().get(`${kind}:${code}`);
  if (!definition) throw new Error(`fixture: ${kind}:${code} no está en el catálogo 0032`);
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

### 8.1 `src/services/identified_catalog.test.ts` (NUEVO)

Mock del repositorio (el resto de la cadena es real y pura):

```ts
const mockLoadReport = jest.fn();
jest.mock('@/services/discovery_repository', () => ({
  loadDiscoveryReport: (...a: unknown[]) => mockLoadReport(...a)
}));

import { loadIdentifiedCatalog, fallbackCatalog } from './identified_catalog';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { DiscoveryReport } from '@/core/value_objects/discovery_report';
```

Helper `supported(kind, id, sampleBytes)` idéntico al de `identify_codes.test.ts` (0032 §8.2). `beforeEach`: `jest.clearAllMocks()`.

- `it('consulta el par (LOCAL_VEHICLE_ID, 7E0)')`: `mockLoadReport.mockResolvedValue(null); await loadIdentifiedCatalog();` → `expect(mockLoadReport).toHaveBeenCalledWith('seat-ibiza-6f', '7E0');`
- `it('CA1: cruza el descubrimiento con el catálogo y solo expone SUPPORTED')`: report `DiscoveryReport.create('seat-ibiza-6f', '7E0', [supported('PID','0C',[0x1a,0xf8]), supported('PID','0D',[0x78]), supported('DID','0093',[0x18]), supported('PID','AB',[0x01,0x02]), DiscoveredCode.create({kind:'PID', id:'05', ecuAddress:'7E0', status:'NOT_SUPPORTED'}), DiscoveredCode.create({kind:'DID', id:'0001', ecuAddress:'7E0', status:'LOCKED', nrc:0x33})])` → resultado: `source === 'discovery'`, `sensors` `toHaveLength(4)`, orden preservado; `sensors[0]` identified true con `definition.name === 'Régimen motor'`; `sensors[1].identified === true` (`'Velocidad del vehículo'`); `sensors[2]` (`'Presión Refrigerante HVAC'`, `definition.odxId === 'IDE00193'`); `sensors[3].identified === false` con `label === 'PID AB'`.
- `it('CA2: sin descubrimiento persistido devuelve el fallback VAG')`: `mockLoadReport.mockResolvedValue(null)` → `source === 'fallback'`, `sensors` length 3, todos `identified === true`, `sensors.map((s) => s.code)` `toEqual(['0093','0001','0002'])`, `sensors[0].label === 'IDE0093'`, `payloadLength === 0` y `sampleBytes` `toEqual([])` en todos.
- `it('un descubrimiento sin ningún SUPPORTED cae al fallback (pantallas nunca vacías)')`: report solo con NOT_SUPPORTED/INCONCLUSIVE → `source === 'fallback'`.
- `it('un fallo del repositorio cae al fallback sin lanzar')`: `mockLoadReport.mockRejectedValue(new Error('sqlite'))` → resuelve con `source === 'fallback'`.
- `it('fallbackCatalog es síncrono y marca source fallback')`: `fallbackCatalog().source === 'fallback'` y `sensors` length 3.

### 8.2 `src/hooks/useIdentifiedCatalog.test.ts` (NUEVO)

```ts
const mockLoadCatalog = jest.fn();
jest.mock('@/services/identified_catalog', () => {
  const actual = jest.requireActual('@/services/identified_catalog');
  return { ...actual, loadIdentifiedCatalog: () => mockLoadCatalog() };
});

import { renderHook, waitFor } from '@testing-library/react-native';
import { useIdentifiedCatalog } from './useIdentifiedCatalog';
```

(`jest.requireActual` conserva `fallbackCatalog` real — el hook lo usa para el estado inicial. `requireActual` aquí NO toca SQLite: `fallbackCatalog` es puro.)

- `it('expone el fallback VAG síncronamente antes de hidratar (CA2)')`: `mockLoadCatalog.mockReturnValue(new Promise(() => {}));` → `result.current.ready === false`, `result.current.source === 'fallback'`, `result.current.sensors` length 3.
- `it('hidrata con el resultado del servicio y marca ready')`: `mockLoadCatalog.mockResolvedValue({ sensors: [identifiedFixture('PID', '0C')], source: 'discovery' });` → `waitFor` `ready === true`; `source === 'discovery'`; `sensors[0].code === '0C'`.
- `it('conserva el fallback y marca ready si la carga falla')`: `mockLoadCatalog.mockRejectedValue(new Error('boom'))` → `waitFor` `ready === true`, `source === 'fallback'`, sensors length 3.
- `it('hidrata exactamente una vez aunque re-renderice')`: `mockLoadCatalog.mockResolvedValue({ sensors: [], source: 'discovery' })`… usar `{ rerender }` y tras `waitFor(ready)`, `rerender(undefined)`; `expect(mockLoadCatalog).toHaveBeenCalledTimes(1);` (nota: el servicio con `sensors: []` no ocurre en producción — aquí solo cuenta llamadas).

### 8.3 `src/lib/sensor_display_catalog.test.ts` (ACTUALIZADO)

SE CONSERVAN VERBATIM: los 4 casos de `getDisplayMeta` legado (IDE00193/IDE00201/IDE00202/IDE99999), `pinButtonState` (3 casos + PIN_LABELS), `MAX_WIDGETS is 3`, `DISPLAY_META has an entry for every catalog DID` (con `ALL_DIDS` legado). SE ACTUALIZAN/AÑADEN:

- AÑADIR `describe('getDisplayMeta — refs canónicas (SPEC 0034)')`:
  - `it('resuelve DID:0093 igual que IDE00193 pero con did = la ref de entrada')`: `const meta = getDisplayMeta('DID:0093');` → `meta?.did === 'DID:0093'`, `meta?.name === 'Presión Refrigerante HVAC'`, `meta?.vizKind === 'gauge'`, `meta?.gaugeMax === 30`, `meta?.thresholds` `toHaveLength(3)`, `meta?.category === 'Climatización'`.
  - `it('resuelve un PID estándar del catálogo 0032')`: `getDisplayMeta('PID:0C')` → `{ did: 'PID:0C', name: 'Régimen motor', unit: 'rpm', kind: 'LINEAR', vizKind: 'gauge', min: 0, max: 16383.75, decimals: 0, gaugeMax: null, thresholds: null, category: 'Motor' }` (assert campo a campo o `toMatchObject`).
  - `it('devuelve undefined para refs fuera de catálogo')`: `getDisplayMeta('DID:ABCD')` y `getDisplayMeta('PID:ZZ')` → undefined.
- `listCategories`: AÑADIR `it('deriva categorías de refs canónicas mixtas')`: `listCategories(['PID:0C', 'PID:0D', 'DID:0093'])` → `['Todos', 'Motor', 'Vehículo', 'Climatización']`. (Los 2 casos legados con `ALL_DIDS` se conservan.)
- `filterByCategory`: casos legados se conservan; AÑADIR `expect(filterByCategory(['PID:0C', 'PID:0D'], 'Motor')).toEqual(['PID:0C']);`
- AÑADIR `describe('migrateStoredPin (RF4/CA4)')`:
  - `expect(migrateStoredPin('IDE00193')).toBe('DID:0093');` `expect(migrateStoredPin('IDE00201')).toBe('DID:0001');` `expect(migrateStoredPin('IDE00202')).toBe('DID:0002');`
  - `expect(migrateStoredPin('PID:0C')).toBe('PID:0C');`
  - `expect(migrateStoredPin('BOGUS')).toBe('BOGUS');`
- `normalizePinned` — ACTUALIZAR expectativas (salida migrada):
  - `normalizePinned(['IDE00193', 'BOGUS'])` → `['DID:0093']`
  - `it('colapsa el mismo sensor en formato legado y canónico (dedupe post-migración)')`: `normalizePinned(['IDE00193', 'DID:0093', 'IDE00201'])` → `['DID:0093', 'DID:0001']`
  - cap: `normalizePinned(['IDE00193', 'IDE00201', 'IDE00202', 'PID:0C'])` → `toHaveLength(MAX_WIDGETS)`
  - vacía/bogus → `[...DEFAULT_PINNED]` (se conserva, ahora canónico).
- `DEFAULT_PINNED` — ACTUALIZAR: `expect([...DEFAULT_PINNED]).toEqual(['DID:0093', 'DID:0001', 'DID:0002']);` (orden normativo 0032 §4).
- AÑADIR `describe('defaultPinnedRefs (RF4)')` usando `identifiedFixture`/`unknownFixture` (§8 helper):
  - identificados `[identifiedFixture('PID','0C'), unknownFixture('PID','AB',[0x01]), identifiedFixture('PID','0D')]` → `['PID:0C', 'PID:0D']` (los no identificados no cuentan, orden preservado).
  - más de 3 identificados → length `MAX_WIDGETS`.
  - `defaultPinnedRefs([])` → `[...DEFAULT_PINNED]`.
- AÑADIR `describe('sanitizePinned')`: `sanitizePinned(['BOGUS'])` → `[]` (a diferencia de normalizePinned, sin fallback).

### 8.4 `src/services/widget_repository.test.ts` (ACTUALIZADO)

Mock de expo-sqlite y estructura EXISTENTE se conservan. Cambios:

- `it('reads DIDs ordered by position and normalizes them')` — ACTUALIZAR expectativa: rows `[{ did: 'IDE00201' }, { did: 'IDE00193' }]` → `expect(result).toEqual(['DID:0001', 'DID:0093']);` (migración RF4/CA4; los asserts del SQL SELECT se conservan).
- AÑADIR `it('las refs canónicas persistidas pasan tal cual')`: rows `[{ did: 'PID:0C' }]` → `['PID:0C']`.
- `it('falls back to DEFAULT_PINNED and never rejects on a SQL failure')` — SE CONSERVA VERBATIM (sigue verde: el catch devuelve `[...DEFAULT_PINNED]`).
- `it('falls back to DEFAULT_PINNED when the persisted list is empty')` — SE CONSERVA (con pins vacíos el flujo pasa por `loadIdentifiedCatalog`: el SELECT de discovery sobre el mock devuelve 0 filas → `loadDiscoveryReport` null → fallback VAG → `defaultPinnedRefs` == `DEFAULT_PINNED`; actualizar SOLO el comentario del caso).
- AÑADIR `it('sin pins pero con descubrimiento persistido, el default son los identificados del vehículo (RF4)')`: encolar 1º el SELECT de pins vacío y 2º el SELECT de discovery con filas `[{ kind: 'PID', id: '0C', status: 'SUPPORTED', payload_length: 2, sample_bytes: '[26,248]', nrc: null }, { kind: 'PID', id: 'AB', status: 'SUPPORTED', payload_length: 1, sample_bytes: '[1]', nrc: null }]` → `await expect(loadPinnedWidgets()).resolves.toEqual(['PID:0C']);` (el no identificado no es anclable).
- `savePinnedWidgets` — 2 casos SE CONSERVAN VERBATIM.

### 8.5 `src/screens/HomeScreen.test.tsx` (ACTUALIZADO)

Mocks de cabecera pasan a (useConnection igual; nota de hoisting: los `let` van ANTES de los `jest.mock`, patrón ya usado en TelemetryAdvancedScreen.test):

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

Imports: quitar `SENSOR_CATALOG`; añadir `import { fallbackVagSensors } from '@/lib/identify_codes';` y `import type { IdentifiedSensor } from '@/lib/identify_codes';` y `import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';`. `beforeEach`/reset: `mockPinned = ['DID:0093', 'DID:0001', 'DID:0002']; mockReadings = {}; mockCatalog = { sensors: fallbackVagSensors(), source: 'fallback', ready: true };`

SE CONSERVAN VERBATIM (siguen verdes con estos mocks): render sin crash, AppHeader brand, colores de scaffold, pill por estado, health cards, reconnect CA6, DTC deshabilitado, navegación Devices/Settings/Logs/TelemetryAdvanced por menú, panel de alertas.

SE ELIMINAN: `renders the sensor menu items` y `navigates to Dashboard with the tapped sensor` (SensorMenu borrado; navegación por-sensor diferida a 0035). Actualizar el doc-comment de cabecera (referencia a SensorMenu) y la nota de `OLD_SCAFFOLD_COLORS` (la exclusión de '#666' por SensorMenu ya no aplica; la lista puede quedarse igual).

SE ACTUALIZA:
- `navigates to Diagnostic…` → mismo flujo y testID, AÑADIR `expect(screen.getByText('Probar conexión')).toBeTruthy();` y `expect(screen.queryByText('Diagnóstico BLE (RF7)')).toBeNull();` (RF6).
- grid 0026: testIDs canónicos — `telemetry-widget-DID:0093`, `telemetry-widget-DID:0001`, `telemetry-widget-DID:0002`.

SE AÑADEN (`describe('catálogo de sensores en Home (SPEC 0034 RF3)')`):
- `it('muestra el contador de sensores identificados y el aviso de descubrimiento en fallback (CA2)')`: default fallback → `screen.getByTestId('home-sensor-catalog')`; `screen.getByTestId('home-sensor-catalog-count').props.children` `toBe(3)`; `screen.getByTestId('home-discovery-notice')` truthy.
- `it('oculta el aviso cuando el catálogo viene de un descubrimiento real')`: `mockCatalog = { sensors: [identifiedFixture('PID', '0C')], source: 'discovery', ready: true };` → `queryByTestId('home-discovery-notice')` null y count `toBe(1)`.
- `it('el botón destacado navega a TelemetryAdvanced')`: press `home-open-telemetry` → `navigate('TelemetryAdvanced')`.
- `it('CA3: un PID estándar anclado renderiza su widget con lectura viva (mockeada)')`: `mockPinned = ['PID:0C']; mockReadings = { 'PID:0C': { did: 'PID:0C', value: 1726, unit: 'rpm', withinRange: true, range: [0, 16383.75] } };` → `const card = screen.getByTestId('telemetry-widget-PID:0C');` `expect(within(card).getByTestId('gauge')).toBeTruthy();` (importar `within`; el valor 1726 es el oráculo verificado 0032/0033 — la Card gauge muestra el valor vía Gauge, basta el testID del gauge + card presente).

### 8.6 `src/screens/TelemetryAdvancedScreen.test.tsx` (REESCRITO — fichero completo nuevo)

Cabecera: mocks de `usePinnedWidgets` (con `mockPinned` canónico `['DID:0093', 'DID:0001', 'DID:0002']`), `useLiveReadings` (**objeto `mockReadings` de referencia estable — conservar el comentario existente sobre el efecto `[readings]`**, ahora inicializado UNA vez como `const mockReadings = {};`), y `useIdentifiedCatalog` (`let mockCatalog`, reset en `beforeEach` a `{ sensors: fallbackVagSensors(), source: 'fallback', ready: true }`). Helpers `identifiedFixture`/`unknownFixture` (§8). `DISCOVERY_SENSORS` fixture del caso CA1: `[identifiedFixture('PID', '0C'), identifiedFixture('PID', '0D'), identifiedFixture('DID', '0093'), unknownFixture('PID', 'AB', [0x01, 0x02])]`.

Casos normativos:

- `it('CA2: sin descubrimiento lista el fallback VAG con el aviso, sin crashear')`: rows `adv-row-DID:0093`, `adv-row-DID:0001`, `adv-row-DID:0002` truthy; `adv-discovery-notice` truthy; `adv-unidentified-section` null.
- `it('CA1: con descubrimiento lista identificados con categoría y el desconocido como "Sin identificar"')`: `mockCatalog = { sensors: DISCOVERY_SENSORS, source: 'discovery', ready: true };` → `adv-row-PID:0C` truthy con `adv-row-PID:0C-category` children `'Motor'`; `adv-row-PID:0D` truthy; `adv-row-DID:0093` truthy; `adv-unknown-PID-AB` truthy con `-label` children `'PID AB'`, `-payload` children `'01 02'`, `-status` children `'Sin identificar'`; `adv-discovery-notice` null. (Los NOT_SUPPORTED nunca llegan a la pantalla: los filtra `identifyCodes` — cubierto en §8.1.)
- `it('los chips derivan de las categorías del catálogo y filtran filas (RF2)')`: con `DISCOVERY_SENSORS`: chips `adv-filter-Todos`, `adv-filter-Motor`, `adv-filter-Vehículo`, `adv-filter-Climatización` presentes; press `adv-filter-Motor` → `adv-row-PID:0C` truthy, `queryByTestId('adv-row-PID:0D')` null, `queryByTestId('adv-row-DID:0093')` null.
- `it('la sección de no identificados no se ve afectada por el filtro de categoría')`: tras press `adv-filter-Motor`, `adv-unknown-PID-AB` sigue truthy.
- `it('anclar un sensor identificado llama toggle con su ref canónica (RF2/CA3-adj)')`: `mockCatalog` discovery, `mockPinned = ['DID:0093', 'DID:0001'];` press `adv-pin-PID:0C` → `expect(mockToggle).toHaveBeenCalledWith('PID:0C');`
- `it('deshabilita el anclaje al llegar al límite')`: `mockPinned = ['DID:0093', 'DID:0001', 'PID:0D'];` → `adv-pin-PID:0C` `accessibilityState?.disabled === true`.
- `it('el desconocido no ofrece ni viz ni anclaje')`: `queryByTestId('adv-pin-PID:AB')` null, `queryByTestId('adv-viz-PID:AB')` null (nota: el testID del unknown es `adv-unknown-PID-AB`, con guion).
- `it('abre y cierra el modal de gráfica para un sensor line (fallback VAG: DID:0001)')`: press `adv-expand-DID:0001` → `adv-chart-modal` truthy; press `adv-chart-close` → null.
- `it('no ofrece Ampliar para gauge/boolean')`: `queryByTestId('adv-expand-DID:0093')` null y `queryByTestId('adv-expand-DID:0002')` null.
- `it('se desmonta limpio con el modal abierto')`: igual que el caso actual, con `adv-expand-DID:0001`.

### 8.7 Bloques aditivos

`src/lib/identify_codes.test.ts` — AÑADIR al final (imports aditivos: `isIdentified`, `fallbackVagSensors`):

```ts
describe('fallbackVagSensors / isIdentified (SPEC 0034)', () => {
  it('sintetiza el catálogo VAG como identificados sin datos de lectura', () => {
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

  it('isIdentified estrecha el tipo', () => {
    const mixed: IdentifiedSensor[] = [...fallbackVagSensors()];
    const known = mixed.filter(isIdentified);
    expect(known).toHaveLength(3);
    expect(known[0].definition.name).toBe('Presión Refrigerante HVAC');
  });
});
```

(OJO al oráculo de labels: `syntheticLabel` usa el `code` hex de 4 chars → `'IDE0093'`, NO el odxId `'IDE00193'`. Es coherente con `codeLabel` de 0028 sobre ids de scanner.)

`src/lib/discovered_code_view.test.ts` — AÑADIR al final (import aditivo `sampleBytesHex`):

```ts
describe('sampleBytesHex (SPEC 0034)', () => {
  it('formatea bytes como pares hex mayúsculas separados por espacio', () => {
    expect(sampleBytesHex([0x1a, 0xf8])).toBe('1A F8');
    expect(sampleBytesHex([0x05])).toBe('05');
  });

  it('devuelve el guion largo para un payload vacío', () => {
    expect(sampleBytesHex([])).toBe('—');
  });
});
```

`src/components/SensorMenu.test.tsx` — **BORRAR el fichero** (el componente desaparece).

---

## 9. Tabla de impacto test-a-test (grep de TODOS los llamadores — lecciones §35/§36/§44)

Símbolos modificados y sus consumidores verificados sobre el árbol real: `DEFAULT_PINNED`, `DISPLAY_META`, `normalizePinned`, `getDisplayMeta`, `SensorMenu`, `loadPinnedWidgets`, pantallas Home/Advanced, `identify_codes`, `discovered_code_view`, `discovery_runner`.

| Suite | Consume | Veredicto | Acción |
|---|---|---|---|
| `screens/HomeScreen.test.tsx` | SensorMenu, SENSOR_CATALOG, grid con DIDs legados, botón RF7 | **ROJA por diseño** | ACTUALIZAR (§8.5, Tests) |
| `screens/TelemetryAdvancedScreen.test.tsx` | testIDs por DID legado, catálogo estático | **ROJA por diseño** | REESCRIBIR (§8.6, Tests) |
| `components/SensorMenu.test.tsx` | componente borrado | **ROJA por diseño** | BORRAR (Tests) |
| `lib/sensor_display_catalog.test.ts` | `DEFAULT_PINNED` con valores legados exactos; `normalizePinned` sin migración | **ROJA por diseño** (2 describe) | ACTUALIZAR (§8.3, Tests) |
| `services/widget_repository.test.ts` | salida sin migrar de `loadPinnedWidgets` | **ROJA por diseño** (1 caso) | ACTUALIZAR (§8.4, Tests) |
| `lib/identify_codes.test.ts` | módulo con cambios ADITIVOS | VERDE | bloque aditivo (§8.7, Tests) |
| `lib/discovered_code_view.test.ts` | módulo con cambios ADITIVOS | VERDE | bloque aditivo (§8.7, Tests) |
| `store/widget_store.test.ts` | `DEFAULT_PINNED` SIMBÓLICO (`[...DEFAULT_PINNED]`) + literales `'IDE00193'` usados como claves opacas (togglePin no valida formato) | **VERDE por diseño** | ninguna |
| `hooks/usePinnedWidgets.test.tsx` | repositorio MOCKEADO; `DEFAULT_PINNED` simbólico; `'IDE00193'` como string opaco del toggle | **VERDE por diseño** | ninguna |
| `components/TelemetryWidgetGrid.test.tsx` | `getDisplayMeta` con DIDs legados — la resolución legacy se CONSERVA (§5.2 `definitionForRef`) | **VERDE por diseño** | ninguna |
| `screens/DashboardScreen.test.tsx` | `readSensor`/`SENSOR_CATALOG` — RF5 DIFERIDO, nada tocado | **VERDE por diseño** | ninguna |
| `lib/sensor_catalog.test.ts` | módulo NO tocado | VERDE | ninguna |
| `navigation/RootNavigator.test.tsx` | importa pantallas sin montarlas (Screen mock → null) | **VERDE por diseño** | ninguna |
| `screens/SettingsScreen.test.tsx` | módulos NO tocados (`discovery_runner` solo gana un export) | VERDE | ninguna |
| `hooks/useLiveReadings.test.ts` / `.refs.test.ts` | hook NO tocado | VERDE | ninguna |
| `services/sensor_reader.test.ts` / `read_code.test.ts` / `discovery_runner.test.ts` / `discovery_repository.test.ts` | módulos NO tocados / export aditivo | VERDE | ninguna |
| resto de la suite mobile (storage, device, logger, BLE, componentes viz, tokens, 0032/0033) | sin intersección | VERDE | ninguna |
| `packages/backend` | `shared` NO se toca en 0034 | VERDE | no requiere corrida obligatoria (opcionalmente barata) |

**Regla dura**: cualquier rojo fuera de las 5 suites marcadas "ROJA por diseño" es una desviación del contrato (de Dev o de Tests), no un "test legado a actualizar".

---

## 10. RF6 — Bloque para el Agente Docs (NO Dev/Tests)

El orquestador verifica cada punto con grep/lectura real (regla §22/§23; en `index.html` prosa con tags SIEMPRE escapada `&lt;tag&gt;`):

1. **`CLAUDE.md` §1** — sustituir la línea `**Propósito**: ...` por:
   > **Propósito**: App Android nativa de telemetría y diagnóstico genéricos para cualquier vehículo OBD-II: descubre on-device los PIDs/DIDs que la centralita soporta, los identifica contra un catálogo offline empaquetado (SAE J1979 + entradas curadas por OEM) y muestra telemetría en vivo de los sensores identificados — sin backend desplegado, sin dashboard web. VAG (Seat Ibiza 6F) es el primer vehículo con catálogo curado, no el objetivo del producto. Ver "Pivote a Android APK exclusivo" arriba.

   Y en `**Vehículos Soportados**`, sustituir las 3 viñetas por:
   > - Cualquier vehículo OBD-II (PIDs estándar SAE J1979 vía auto-descubrimiento on-device)
   > - VAG (Volkswagen Group) — catálogo curado inicial (Seat Ibiza 6F, MQB A0)
   > - Extensible a otros OEM (entradas JSON del catálogo empaquetado, SPEC 0032)
2. **`README.md`** — sustituir el párrafo de la línea 3 (`Android app for reading vehicle data...`) por:
   > Android app for generic vehicle telemetry and diagnostics over OBD II/UDS, directly from the phone/tablet via BLE — no backend deployment, no web dashboard. The app auto-discovers the PIDs/DIDs the car supports, identifies them against a bundled offline catalog (SAE J1979 standard PIDs + OEM-curated entries) and renders live telemetry for any identified sensor. VAG (Seat Ibiza 6F) is the first curated vehicle, not the product's target. See [specs/ANDROID_MOBILE_ROADMAP.md](specs/ANDROID_MOBILE_ROADMAP.md) for the current direction (decided 2026-07-21).

   Y en "📱 Features (MVP)": la viñeta `✅ HVAC diagnostics (decision tree)` pasa a `✅ Catalog-driven telemetry UI (auto-discovered sensors; HVAC as first curated set)`.
3. **`docs/index.html`** — (a) línea ~379: `<p>Plataforma universal de diagnóstico OBD II para vehículos</p>` → `<p>Telemetría y diagnóstico de cualquier vehículo por auto-descubrimiento OBD II</p>`; (b) el párrafo intro (~448-449) pasa a: "**DeepDeepCar** es una app Android de telemetría y diagnóstico para cualquier vehículo OBD II: descubre en el propio dispositivo los códigos que soporta la centralita, los identifica contra un catálogo offline (SAE J1979 + curados por fabricante) y muestra sus lecturas en vivo vía Bluetooth (Vgate iCar Pro). VAG / Seat Ibiza 6F es el primer vehículo curado, no el límite del producto."; (c) sección/fila de la SPEC 0034 según reglas de Docs (esta SPEC redefine el producto y trae flujo nuevo → amerita sección propia + nav). Verificación en navegador real (regla §23).
4. **Bookkeeping estándar de Docs**: marcar `[x]` SOLO RF/CA verificados por tests (RF1-RF4, RF6-docs, CA1-CA5); **CA6 y CA7 quedan `[ ]` con nota "verificación manual del usuario"** (regla §32, sin narrativas alternativas); RF5 anotado como DIFERIDO a SPEC 0035 según la Reconciliación de alcance; stats por fuente que le pase el orquestador (regla §26/§36: `jest --coverage` real, campos rollup de `PROJECT_METADATA.json` propagados y verificados programáticamente).

---

## 11. Pasos del orquestador

1. **Antes de lanzar agentes**: añadir a la SPEC 0034 la sección `## Reconciliación de alcance` (§0.1: RF5 + cláusula Dashboard de CA6 → SPEC 0035) y **confirmarla con el usuario** (patrón CLAUDE.md §4.2). Crear `specs/backlog/0035_FEATURE_GenericSensorDashboard.md` (Dashboard acepta ref genérica `kind`+`code` vía navegación tipada, heurística §0.5, `useSensorHistory` por ref, actualización de `DashboardScreen.test.tsx` y `navigation/types.ts`).
2. Lanzar **Tests (§8) y Dev (§5-§7) EN PARALELO** con este contrato verbatim. Recordatorios duros: Tests escribe contra contrato (no contra código verde) y es el ÚNICO que toca/borra `*.test.*`; Dev es el único que toca producción y borra `SensorMenu.tsx`; NADIE comitea (regla sub-agentes, LESSONS §33).
3. **Verificación propia del orquestador**: `cd packages/mobile && ../../node_modules/.bin/jest.cmd --silent` + typecheck mobile (`npx tsc --noEmit`). Backend opcional (shared intacto). Después `jest --coverage` para las métricas de Docs (regla §26).
4. **Review** apuntado a: (a) wiring de hooks — hidratación única, `useMemo` sobre `sensors`, efecto de historia sin bucle (R1, lección §12); (b) migración de pins correcta y write-through re-persistiendo canónico; (c) CERO lecturas simuladas en el fallback (identidades sin valores); (d) sin imports colgantes de `SensorMenu`/`SENSOR_CATALOG` en Home; (e) ningún test fuera de las 5 suites "ROJA por diseño" modificado.
5. **Docs** con el bloque §10 + checklist con evidencia; el orquestador verifica con `git diff`/grep antes de comitear (reglas §22/§26/§36).
6. CA6/CA7 quedan `[ ]` (manual, usuario, con hardware/dispositivo); comparten la sesión de coche pendiente con 0024 RF7 y 0033 CA6. Sin prebuild/APK en este ciclo (cero cambios nativos).
