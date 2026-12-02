# Contrato de Arquitectura — SPEC 0035: Dashboard genérico por-sensor (RF5 diferido de 0034)

**Arquitecto**: orquestador (Opus 4.8), context-pack completo cargado 2026-07-28.
**Base reutilizada (NO rehacer)**: `readCode`/`readCodeByRef` (0033, `services/sensor_reader.ts`), `getDisplayMeta`/`ResolvedDisplayMeta`/`VizKind` (0034, `lib/sensor_display_catalog.ts`), `SensorReadingResponseDTO.rawHex` (0033, `shared/dto.ts`).

---

## §0. Grep de call-sites (regla §35/§36/§44 — obligatorio)

Símbolos tocados y TODOS sus consumidores en `src/`:

1. **`RootStackParamList['Dashboard']`** (param de ruta, `navigation/types.ts:12`). Consumidores del param `sensor` en runtime:
   - `navigation/RootNavigator.tsx:36` — `options={({route}) => ({title: route.params.sensor.name})}`. **SE MODIFICA** (usa `ref` + `getDisplayMeta`).
   - **NINGÚN** `navigation.navigate('Dashboard', …)` existe hoy en runtime (Dashboard quedó sin punto de entrada tras el rediseño de Home 0025). RF4 AÑADE dos.
   - `navigation/RootNavigator.test.tsx` — mockea `Screen`, captura `options` pero **NUNCA invoca** la función `options` de Dashboard (solo lee `screens.Home.options.headerShown`). ⇒ **NO se rompe** por el cambio de tipo/función. No tocar.
2. **`DashboardScreen` props** — consumidores:
   - `screens/DashboardScreen.test.tsx` — monta con `<DashboardScreen />` y `<DashboardScreen sensor={SENSOR_CATALOG[1|2]} />` (prop directa, NO ruta). **SE ACTUALIZA** (RF5, tabla §6).
   - `navigation/RootNavigator.tsx:35` — `component={DashboardScreen}`. Sin cambios de tipo necesarios (props opcionales).
3. **`readSensor`** (mock actual del test) → el screen pasa a llamar **`readCodeByRef`**. El test debe mockear `readCodeByRef` (§6). `readSensor`/`readCode` NO se modifican.
4. **`TelemetryWidgetCard` / `TelemetryWidgetGrid`** — se les AÑADE prop `onOpen` opcional (aditivo, retro-compat). Consumidores:
   - `HomeScreen.tsx` (grid) — cablea `onOpen` → navigation (RF4).
   - `TelemetryAdvancedScreen.tsx` (card por fila `adv-viz-${ref}`) — cablea `onOpen` → navigation (RF4).
   - `components/TelemetryWidgetCard.test.tsx` y `components/TelemetryWidgetGrid.test.tsx` (si existen) — `onOpen` es opcional ⇒ tests existentes sin `onOpen` siguen verdes. Añadir 1 caso nuevo cada uno (§6).

**Concurrencia/mutex (§44)**: el screen lee EXCLUSIVAMENTE vía `readCodeByRef` (que enruta a `readCode`/`readSensor`, ambos dentro del mutex `enqueueTransportOp` de 0033). NUNCA toca `session.connector`/`session.handler` directamente. Sin nuevo camino de transporte.

---

## §1. Decisión de diseño central — reconciliación CA2 (render idéntico) × RF2 (branch por vizKind)

**Tensión real**: la entrada VAG `IDE00201` tiene `vizKind: 'line'` en el catálogo, pero el Dashboard ACTUAL la renderiza con **Gauge** (porque hoy ramifica por `sensor.kind === 'BITFIELD'`, y LINEAR → `LinearView` que siempre pinta Gauge). El test existente afirma `getByTestId('gauge')` para ella. Un branch de tres formas estilo `TelemetryWidgetCard` (line → LineChart sin gauge) le quitaría el gauge y **rompería CA2** ("EXACTAMENTE igual que hoy").

**Decisión (COMMIT)**: el Dashboard es la **vista de DETALLE** y muestra el SUPERCONJUNTO. Ramifica **boolean vs. numérico**, NO en tres:
- `meta.vizKind === 'boolean'` → **`BitfieldView`** (BooleanIndicator + valor). Idéntico a hoy.
- `meta.vizKind === 'gauge' | 'line'` (numérico) → **`LinearView`** (Gauge + valor + estado + AlertBanner + LineChart de histórico). Idéntico a hoy.
- `meta === undefined` (RF3, raw) → **`RawView`** (payload hex, sin gráfica, sin crash).

**Justificación**: (1) CA2 es AC dura y queda satisfecha verbatim — toda entrada VAG numérica (IDE00193 gauge, IDE00201 line) rinde gauge+chart como hoy; IDE00202 boolean rinde igual. (2) CA1 (PID:0C, gauge) cae en `LinearView`. (3) RF2 "las tres vizKind … misma heurística": la heurística se aplica al RESOLVER meta vía `getDisplayMeta` (la vizKind existe y gobierna gaugeMax/etiquetas); el detalle agrupa line+gauge como "numérico con gauge+chart" a propósito — es una pantalla de detalle, muestra la unión, no la forma compacta de la tarjeta. Divergencia respecto a `TelemetryWidgetCard` documentada y deliberada. Si el usuario prefiere tres formas distintas en detalle, es un cambio de producto post-CA5.

**Gauge min/max en detalle**: usar `meta.min ?? 0` / `meta.max ?? 0` (idéntico a hoy: hoy usa `sensor.min`/`sensor.max`, p. ej. IDE00193 = 5/16). **NO** usar `meta.gaugeMax` en el detalle (eso es de la tarjeta compacta) → preserva CA2 exacto. `classifyByRange(value, meta.min??0, meta.max??0)` para el estado, igual que hoy.

---

## §2. `navigation/types.ts` (MODIFICADO)

```ts
// Migración completa (no hay call-site runtime con `sensor`): el param de Dashboard
// pasa a una ref canónica/legada (string) — la misma clave que getDisplayMeta/readCodeByRef.
Dashboard: { ref: string };
```
- Quitar el `import type { SensorCatalogEntry }` si queda sin uso (verificar: `HomeScreenProps` etc. no lo usan → se puede quitar). `DashboardScreenProps` sin cambios de firma (deriva de `RootStackParamList`).

## §3. `navigation/RootNavigator.tsx` (MODIFICADO)

- `import { getDisplayMeta } from '@/lib/sensor_display_catalog';`
- Opción de Dashboard:
```ts
options={({ route }) => ({ title: getDisplayMeta(route.params?.ref ?? '')?.name ?? 'Detalle' })}
```
  (ref raw sin meta → título `'Detalle'`.)

## §4. `screens/DashboardScreen.tsx` (REESCRITO, conservando LinearView/BitfieldView)

### Firma de props
```ts
type Props = Partial<DashboardScreenProps> & {
  sensor?: SensorCatalogEntry;   // legado: prop directa (tests 0008); ref = sensor.did
  sensorRef?: string;            // override directo de ref (tests nuevos/embedding). NO llamar 'ref' (reservado por React).
};
```

### Resolución de la ref (orden EXACTO)
```ts
const ref: string =
  props.sensor?.did              // legado VAG ('IDE00201') → readCodeByRef enruta a readSensor (CA2 exacta)
  ?? props.sensorRef             // override directo ('PID:0C' | 'DID:0093' | 'IDE00193')
  ?? props.route?.params?.ref    // navegación real
  ?? DEFAULT_SENSOR.did;         // 'IDE00193' → bare <DashboardScreen/> == 0006 (retro-compat)
const meta = getDisplayMeta(ref); // ResolvedDisplayMeta | undefined
```

### Lectura (mutex 0033)
- Reemplazar `readSensor(sensor.did)` por **`readCodeByRef(ref)`** (import desde `@/services/sensor_reader`).
- Resto del ciclo idéntico: `useAutoRefresh(refresh, 500, true)`, `useSensorHistory()` (persist + initialHistory seed), `pushReading`, `setConnected(false)` en catch, `ReconnectButton` on `!connected`.

### Render
```
title testID="dashboard-title" = meta?.name ?? ref
if meta === undefined:            <RawView reading={reading} refLabel={ref} />
else if meta.vizKind==='boolean': <BitfieldView reading={reading} sensor={metaAsSensor} />
else:                             <LinearView reading={reading} history={history} sensor={metaAsSensor} />
{!connected && <ReconnectButton onPress={refresh} />}
```
- `LinearView`/`BitfieldView` HOY tipan `sensor: SensorCatalogEntry` y usan `.min .max .unit .name .kind`. `ResolvedDisplayMeta extends SensorCatalogEntry` (incluye did/name/unit/kind/min/max) ⇒ **`meta` es asignable directamente** a esas props sin adaptador. Pasar `sensor={meta}`.
- `LinearView`/`BitfieldView` internos: **sin cambios de cuerpo** (siguen usando `sensor.min/max/unit/name`). Solo cambia el selector (era `sensor.kind==='BITFIELD'`, ahora `meta.vizKind==='boolean'` — equivalentes: getDisplayMeta pone kind='BITFIELD' ssi decode BITFIELD ssi vizKind 'boolean').

### `RawView` (NUEVO, RF3) — pantalla de detalle mínima para código sin identificar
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
- Sin Gauge, sin LineChart, sin classifyByRange (no hay valor numérico). No crashea con `reading` null ni con `rawHex` ausente.

## §5. RF4 — puntos de entrada (aditivo)

### `components/TelemetryWidgetCard.tsx` (MODIFICADO — aditivo)
- Añadir a props: `onOpen?: () => void;`
- Envolver **el cuerpo** (`<WidgetBody/>`) en un `Pressable` con `testID={`${testID}-open`}` `accessibilityRole="button"` `onPress={onOpen}` **solo si `onOpen`** (si no, render actual). El botón `-unpin` de la cabecera queda FUERA de ese Pressable (cabecera separada del cuerpo) → no colisionan los taps.

### `components/TelemetryWidgetGrid.tsx` (MODIFICADO — aditivo)
- Añadir a props: `onOpen?: (did: string) => void;`
- Pasar a cada `TelemetryWidgetCard`: `onOpen={onOpen ? () => onOpen(did) : undefined}`.

### `screens/HomeScreen.tsx` (MODIFICADO — RF4)
- En `<TelemetryWidgetGrid … />` añadir `onOpen={(ref) => navigation?.navigate('Dashboard', { ref })}`.

### `screens/TelemetryAdvancedScreen.tsx` (MODIFICADO — RF4)
- Firma: `_props?: Partial<TelemetryAdvancedScreenProps>` ya existe. Usar `_props?.navigation`.
- En la fila identificada, pasar `onOpen` al card:
  `<TelemetryWidgetCard testID={`adv-viz-${ref}`} meta={meta} reading={…} history={…} onOpen={() => _props?.navigation?.navigate('Dashboard', { ref })} />`
- El botón "Ampliar" (modal, solo line) y los de anclar se conservan intactos.

## §6. Tests — tabla test-a-test (RF5, reglas §35/§36/§45)

### `screens/DashboardScreen.test.tsx` (ACTUALIZADO)
Cambio transversal: mockear **`readCodeByRef`** en vez de `readSensor`:
```ts
const mockRead = jest.fn();
jest.mock('@/services/sensor_reader', () => ({
  readCodeByRef: (...a: unknown[]) => mockRead(...a),
  readSensor: (...a: unknown[]) => mockRead(...a), // por si algún resto lo referencia
  NoActiveSessionError: class extends Error {}
}));
```
| Test (intención conservada) | Cómo queda |
|---|---|
| mounts without crashing | `<DashboardScreen/>` (default IDE00193). Igual. |
| shows value after first refresh (CA1) | `mockRead.mockResolvedValue(baseReading)`; assert `sensor-value`. Igual. |
| alert on out-of-range (CA4) | `value:30, withinRange:false`; assert `alert-banner`. Igual (IDE00193 gauge→LinearView). |
| reconnect on fetch failure (CA7) | `mockRead.mockRejectedValue(...)`; assert `reconnect-button`. Igual. |
| persists reading (0007 CA1) | assert `mockPersist` called with reading. Igual. |
| **IDE00201 LINEAR sin error (0008 CA3/CA4)** | `<DashboardScreen sensor={SENSOR_CATALOG[1]} />`; assert título `'Corriente N280 Compresor'`, `getByTestId('gauge')` truthy, `alert-banner` null. **DEBE seguir mostrando gauge** (validación de la decisión §1: line-vizKind → LinearView → gauge). |
| **IDE00202 BITFIELD (0008 CA5)** | `<DashboardScreen sensor={SENSOR_CATALOG[2]} />`; assert `boolean-indicator`, `gauge` null. Igual. |
| theming title/status (0027 CA2) | igual (default). `getByText('Estado: OK')` sigue existiendo en LinearView. |
| theming reconnect (0027 CA2) | igual. |
| **NUEVO — PID:0C detalle (CA1)** | `render(<DashboardScreen sensorRef="PID:0C" />)`; `mockRead.mockResolvedValue({did:'PID:0C',value:1726,unit:'rpm',withinRange:true,range:[0,16383.75]})`; assert título `'Régimen motor'`, unidad rpm en `sensor-value` (`1726 rpm`), `getByTestId('gauge')`. Oráculo de meta (name/unit/gauge) = catálogo real `getDisplayMeta('PID:0C')`, NO mockeado. |
| **NUEVO — ref raw sin identificar (CA3)** | `render(<DashboardScreen sensorRef="PID:FE" />)` (PID no en catálogo → meta undefined); `mockRead.mockResolvedValue({did:'PID:FE',value:2,unit:'',withinRange:true,range:[0,0],rawHex:'1AF8'})`; assert `raw-payload` = `'1AF8'`, `queryByTestId('gauge')` null, no throw. |

> Nota §45: `SENSOR_CATALOG[1]`/`[2]` deben seguir siendo IDE00201/IDE00202 respectivamente (dependencia de VALOR literal, no solo forma). Verificar `SENSOR_CATALOG[1].did==='IDE00201'` sigue cierto antes de usarlos como oráculo. `PID:FE` debe NO existir en el catálogo 0032 (verificar `getDisplayMeta('PID:FE')===undefined`).

### `components/TelemetryWidgetCard.test.tsx` (si existe: +1 caso; si no existe: crear mínimo)
- Caso nuevo: con `onOpen` mock, `fireEvent.press(getByTestId('<testID>-open'))` → `onOpen` llamado 1 vez. Sin `onOpen`, no hay `-open` (los tests previos sin onOpen siguen verdes).

### `components/TelemetryWidgetGrid.test.tsx` (si existe: +1 caso)
- Con `onOpen` mock, press del `-open` de una card → `onOpen` llamado con el `did` correcto.

### `screens/HomeScreen.test.tsx` / `TelemetryAdvancedScreen.test.tsx`
- Solo añadir aserción si ya montan con `navigation` mock: press del card `-open` navega a `'Dashboard'` con `{ ref }`. Si hoy montan sin navigation, dejar como está (retro-compat) — el cableado se cubre en Card/Grid.

## §7. RNF y límites
- Cero deps nuevas, cero nativo, shell Revlink intacto. Solo presentación + hooks.
- No tocar `LinearView`/`BitfieldView` internals salvo el tipo de `sensor` (ya compatible por herencia). No tocar `readCode`/`readSensor`/`getDisplayMeta`/mutex.
- Estilos nuevos (`RawView`) reutilizan `styles.status`/`styles.reading` existentes → sin tokens nuevos.

## §8. CA → evidencia
- CA1 → test PID:0C detalle (name/unit/gauge del catálogo real + lectura mock).
- CA2 → tests IDE00201/IDE00202 conservados (gauge/boolean idénticos) + theming.
- CA3 → test ref raw (`PID:FE`) sin crash, payload hex.
- CA4 → `jest --silent` verde en mobile + `tsc --noEmit` limpio.
- CA5 → **manual del usuario** (dispositivo): tap de widget abre detalle Revlink sin desbordes. NO marcar `[x]` sin esa verificación (§32).
