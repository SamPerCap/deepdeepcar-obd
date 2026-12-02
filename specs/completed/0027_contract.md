# SPEC 0027 — Contrato de Arquitectura (Retema Revlink de pantallas secundarias + header nativo)

Retema puramente presentacional de `DevicesScreen`, `DashboardScreen` (solo su propio chrome), `DiagnosticProbeScreen`, `AlertBanner` y el header nativo del stack (`RootNavigator`), sustituyendo los hex de scaffold por tokens de `@/theme/tokens` (SPEC 0025). **Cero lógica de dominio nueva.** Contrato exacto para que **Tests y Dev trabajen en paralelo sobre ficheros disjuntos (`*.tsx` vs `*.test.tsx`) con verde-a-la-primera** (CLAUDE.md §4.2).

Convenciones confirmadas contra el código real (no supuestas):
- Tests co-localizados: `jest.config.js` → `roots: ['<rootDir>/src']`, `testMatch: ['**/*.test.tsx','**/*.test.ts']`. Cada test junto a su fichero. NO existe `tests/unit/`.
- `preset: 'jest-expo'`, `coverageThreshold` global 80%. Los 5 ficheros fuente tocados NO están excluidos de `collectCoverageFrom` → sus tests deben cubrir las ramas nuevas (severidades del banner, estado disabled del probe, estado disconnected del dashboard).
- Alias `@/*` → `packages/mobile/src/*`.
- El matcher `toHaveStyle` YA se usa en el repo (`AppHeader.test.tsx:46`) → disponible; aplana arrays de estilo (`[styles.x, {backgroundColor}]`), así que sirve para nodos con estilo compuesto.
- Tokens disponibles (verbatim de `tokens.ts`): `colors.{bg,bgWash,surface,surface2,fg,muted,border,borderStrong,accent,accentDim,accentLine,data2,success,successDim,warn,warnDim,danger,dangerDim}`, `spacing.{xs4,sm8,md12,lg16,xl20,xxl24}`, `radii.{sm9,md14,pill999}`, `fonts.{display,displayBold,mono,monoRegular,body}`.
- **`tokens.ts` NO se modifica.** Toda necesidad se cubre con tokens existentes (verificado abajo, ningún tono falta).

---

## 0. Decisiones del Arquitecto (sanity-check del orquestador)

### 0.1 RF4 — Color del texto de `AlertBanner`: **`colors.bg` (oscuro), NO blanco/`colors.fg`**

La SPEC ofrecía "`colors.fg` o blanco fijo" — **ambas son claras y FALLAN** sobre el fondo `warn`. Contraste WCAG (luminancia relativa, texto sobre fondo sólido):

| Fondo | Texto claro (`#fff`/`fg`) | Texto oscuro (`colors.bg` #03080f) |
|---|---|---|
| `colors.warn` `#f0b135` (Warning) | **≈1.9 : 1** ❌ (falla incluso 3:1) | **≈10.4 : 1** ✅ AAA |
| `colors.danger` `#f14445` (Error) | ≈3.7 : 1 ⚠️ (falla AA texto normal) | **≈5.3 : 1** ✅ AA |

Un único color de texto no puede servir bien a ambos fondos brillantes; el texto **oscuro** pasa AA en los dos, el claro falla en el ámbar. **Decisión: `text.color = colors.bg`.** Ningún CA asERTa el color de texto (CA4 solo mira el `backgroundColor`), así que esto no afecta al verde; es una decisión de calidad/accesibilidad. Si el usuario prefiere blanco por consistencia de marca (a costa del contraste), es un cambio de 1 línea — flaguearlo.

### 0.2 RF2 — `DashboardScreen` recibe fondo oscuro (`colors.bg`), con salvedad de secuencia vs SPEC 0026

El patrón de botón primario portado de `HomeScreen` (`backgroundColor: colors.accentDim` translúcido + borde `accentLine` + texto `accent`) **solo se lee correctamente sobre fondo oscuro**; sobre blanco queda lavado. Para que el botón "Reconectar" y el texto de estado (`colors.fg`/`muted`) sean legibles, las 3 pantallas reciben `backgroundColor: colors.bg`.

**Salvedad (a sanity-checkear):** `Gauge`/`LineChart`/`BooleanIndicator` (propiedad de SPEC 0026 RF7, **fuera de alcance aquí**) todavía usan colores de scaffold (`#2f6fed`, `#333`, `#fff`) — verificado en disco. Al oscurecer el fondo del Dashboard AHORA, esos widgets quedarán con sus colores claros/oscuros sobre negro hasta que 0026 los retematice; algún texto oscuro interno (p.ej. `#333`) quedará de bajo contraste **de forma transitoria**. La SPEC desacopla explícitamente el orden respecto a 0026 y acota Dashboard a "chrome", así que asumo este transitorio como aceptable. Alternativa si el orquestador lo prefiere: NO oscurecer el fondo del Dashboard en esta SPEC y diferirlo a 0026 (pero entonces el botón primario portado se ve lavado). **Elegido: oscurecer ahora.**

### 0.3 RF5 — Fuente del título del header nativo: `fonts.mono` (JetBrainsMono_500Medium)

RF5 permite `fonts.mono` o `fonts.display`. Elijo **`fonts.mono`**: los títulos son de longitud variable (p.ej. "Corriente N280 Compresor"), y `fonts.display` (Orbitron, muy ancha) truncaría. `fonts.mono` es más legible en el header.

**Fiabilidad de `headerTitleStyle.fontFamily` en `@react-navigation/native-stack`:** SÍ se respeta, PERO solo si la fuente está cargada por `expo-font`/`useFonts`. `App.tsx` (SPEC 0025 §8) ya carga `JetBrainsMono_500Medium` (= `fonts.mono`) → renderiza. Si no estuviera cargada, cae en silencio a la fuente del sistema (no rompe). **Gotcha aplicado:** NO combinar `fontWeight` con `fontFamily` en `headerTitleStyle` — la familia ya codifica el peso (`_500Medium`); añadir `fontWeight` provoca conflictos de resolución en algunas versiones. Por eso `headerTitleStyle = { fontFamily: fonts.mono }` **sin** `fontWeight`. Es manual-verify (CA7); el test unitario solo asERTa el valor de la opción (§6).

### 0.4 Adiciones necesarias (no son "hex nuevos": son tokens sobre nodos que hoy no tienen color)

Varios nodos hoy no declaran color (heredan negro sobre blanco de scaffold). Al pasar a fondo oscuro, DEBEN recibir un token o quedan invisibles. Estas adiciones son **obligatorias** aunque no aparezcan en la lista de hex de la SPEC:
- Contenedores raíz → `backgroundColor: colors.bg`.
- Títulos/nombres/valores sin color → `colors.fg`.
- `TextInput` (Diagnostic) → `color: colors.fg`, `backgroundColor: colors.surface2`, y prop JSX `placeholderTextColor={colors.muted}`.

---

## 1. `DevicesScreen.tsx` (MODIFICADO — Dev) — mapeo exhaustivo (RF1, CA1)

Lista de hex prohibidos CA1: `['#2f6fed','#fff','#c62828','#e8f0fe','#eee','#666','#999']`.

| Nodo / style key | Valor actual | Token destino | Nota |
|---|---|---|---|
| `container.backgroundColor` | (ninguno) | **`colors.bg`** | adición obligatoria (§0.4) |
| `title.color` | (ninguno, negro) | **`colors.fg`** | adición obligatoria |
| `scanButton.backgroundColor` | `#2f6fed` | **`colors.accentDim`** | + `borderWidth: StyleSheet.hairlineWidth`, `borderColor: colors.accentLine` (patrón primario HomeScreen §referencia) |
| `scanButtonText.color` | `#fff` | **`colors.accent`** | |
| `error.color` | `#c62828` | **`colors.danger`** | |
| `deviceRow.backgroundColor` | (ninguno) | **`colors.surface2`** | RF1 "filas → surface2" |
| `deviceRow.borderBottomColor` | `#eee` | **`colors.border`** | |
| `deviceRowSelected.backgroundColor` | `#e8f0fe` | **`colors.accentDim`** | RF1 "fila seleccionada → accentDim" |
| `deviceName.color` | (ninguno, negro) | **`colors.fg`** | adición obligatoria |
| `deviceRssi.color` | `#666` | **`colors.muted`** | |
| `deviceStatus.color` | `#2f6fed` | **`colors.accent`** | RF1 "estado → accent" |
| `empty.color` | `#999` | **`colors.muted`** | |

**testIDs nuevos (para que CA1 verifique los nodos `Pressable`, no alcanzables por texto):**
- Añadir `testID="scan-button"` al `Pressable` del botón escanear.
- Añadir `testID={`device-row-${item.id}`}` al `Pressable` de fila del `renderItem`.

**Spacing/radii (token-purity, ningún CA los asERTa — usar estos exactos para no derivar):** `padding:16→spacing.lg`; `scanButton.paddingVertical:12→spacing.md`, `borderRadius:8→radii.md`; `spinner.marginTop:12→spacing.md`; `error.marginTop:12→spacing.md`; `deviceRow.paddingVertical:12→spacing.md`, `paddingHorizontal:8→spacing.sm`; `deviceStatus.marginTop:2` (sin token → dejar `2`); `empty.marginTop:24→spacing.xxl`; `title.marginBottom:16→spacing.lg`.

---

## 2. `DashboardScreen.tsx` (MODIFICADO — Dev, solo su `StyleSheet`) — RF2, CA2

Lista de hex prohibidos CA2: `['#666','#2f6fed','#fff']`. **NO tocar `Gauge`/`LineChart`/`BooleanIndicator`** (SPEC 0026 RF7).

| Nodo / style key | Valor actual | Token destino | Nota |
|---|---|---|---|
| `container.*` (ScrollView) | (sin bg) | **añadir `backgroundColor: colors.bg` al `style` del `ScrollView`** (no a `contentContainerStyle`) | §0.2; rellena todo el área |
| `title.color` | (ninguno) | **`colors.fg`** | adición obligatoria |
| `reading.color` | (ninguno) | **`colors.fg`** | adición obligatoria (nodo propio del Dashboard, no de Gauge) |
| `status.color` | `#666` | **`colors.muted`** | |
| `reconnect.backgroundColor` | `#2f6fed` | **`colors.accentDim`** | + `borderWidth: StyleSheet.hairlineWidth`, `borderColor: colors.accentLine` |
| `reconnectText.color` | `#fff` | **`colors.accent`** | |

**testIDs:** ninguno nuevo. `reconnect-button` ya existe; `dashboard-title` ya existe; el texto de estado y el label del botón se alcanzan por texto (§5).

**Spacing/radii:** `container.padding:16→spacing.lg`; `title.marginBottom:16→spacing.lg`; `reading.marginTop:8→spacing.sm`; `status.marginBottom:8→spacing.sm`; `reconnect.paddingVertical:12→spacing.md`, `paddingHorizontal:24→spacing.xxl`, `borderRadius:8→radii.md`, `marginTop:12→spacing.md`.

---

## 3. `DiagnosticProbeScreen.tsx` (MODIFICADO — Dev) — RF3, CA3

Lista de hex prohibidos CA3: `['#555','#ccc','#2f6fed','#a9bdea','#fff','#e8f5e9','#2e7d32','#1b5e20','#4c7c50','#c62828']`.

| Nodo / style key | Valor actual | Token destino | Nota |
|---|---|---|---|
| `container.backgroundColor` | (ninguno) | **`colors.bg`** | adición obligatoria |
| `title.color` | (ninguno) | **`colors.fg`** | adición obligatoria |
| `subtitle.color` | `#555` | **`colors.muted`** | |
| `label.color` | `#555` | **`colors.muted`** | |
| `input.borderColor` | `#ccc` | **`colors.borderStrong`** | borde visible sobre oscuro |
| `input.color` | (ninguno) | **`colors.fg`** | adición obligatoria (texto tecleado) |
| `input.backgroundColor` | (ninguno) | **`colors.surface2`** | affordance de campo sobre oscuro |
| `<TextInput placeholderTextColor>` | (prop ausente) | **`placeholderTextColor={colors.muted}`** | prop JSX, no style |
| `probeButton.backgroundColor` | `#2f6fed` | **`colors.accentDim`** | + `borderWidth: StyleSheet.hairlineWidth`, `borderColor: colors.accentLine` |
| `probeButtonDisabled.backgroundColor` | `#a9bdea` | **`colors.surface2`** | + `borderColor: colors.border` |
| `probeButtonText.color` | `#fff` | **`colors.accent`** | |
| `result.backgroundColor` | `#e8f5e9` | **`colors.successDim`** | + `borderWidth: StyleSheet.hairlineWidth`, `borderColor: colors.success` (define la tarjeta sobre oscuro) |
| `resultLabel.color` | `#2e7d32` | **`colors.success`** | |
| `resultValue.color` | `#1b5e20` | **`colors.fg`** | valor titular, máxima legibilidad (mismo lenguaje que HealthCard: label coloreado, valor fg) |
| `resultRaw.color` | `#4c7c50` | **`colors.muted`** | |
| `error.color` | `#c62828` | **`colors.danger`** | |

**testID nuevo:** añadir `testID="probe-button"` al `Pressable` de la sonda (para asertar bg normal y disabled). `probe-result`, `probe-result-value`, `probe-result-raw`, `probe-error` ya existen y se conservan.

**Spacing/radii:** `container.padding:16→spacing.lg`; `title.marginBottom:8→spacing.sm`; `subtitle.marginBottom:20→spacing.xl`; `label.marginBottom:4→spacing.xs`; `input.borderRadius:8→radii.sm`, `paddingHorizontal:12→spacing.md`, `paddingVertical:10` (sin token → dejar `10`), `marginBottom:16→spacing.lg`; `probeButton.paddingVertical:12→spacing.md`, `borderRadius:8→radii.md`; `spinner.marginTop:12→spacing.md`; `result.marginTop:20→spacing.xl`, `padding:16→spacing.lg`, `borderRadius:8→radii.md`; `resultLabel.marginBottom:4→spacing.xs`; `error.marginTop:16→spacing.lg`.

---

## 4. `AlertBanner.tsx` (MODIFICADO — Dev) — RF4, CA4

| Elemento | Valor actual | Destino |
|---|---|---|
| `backgroundColor` (línea 24) | `severity === 'Warning' ? '#f59e0b' : '#c62828'` | **`severity === 'Warning' ? colors.warn : colors.danger`** |
| `styles.text.color` | `#fff` | **`colors.bg`** (§0.1, decisión de contraste) |
| `styles.banner.borderRadius` | `8` | `radii.sm` (opcional token-purity) |
| `styles.banner.padding` | `12` | `spacing.md` (opcional) |
| `styles.banner.marginVertical` | `8` | `spacing.sm` (opcional) |

`testID="alert-banner"` se conserva. Props y comportamiento (`visible`, `message`, `severity`, `return null`) **sin cambios**. Importar `colors`, `spacing`, `radii` de `@/theme/tokens`.

---

## 5. `RootNavigator.tsx` (MODIFICADO — Dev) — RF5, CA5

Añadir `screenOptions` a nivel de `<Stack.Navigator>` (Home mantiene su `options={{ headerShown: false }}` — el header temado no le afecta porque está oculto):

```tsx
import { colors, fonts } from '@/theme/tokens';
// ...
<Stack.Navigator
  initialRouteName="Home"
  screenOptions={{
    headerStyle: { backgroundColor: colors.surface },
    headerTintColor: colors.fg,               // título + flecha de volver
    headerTitleStyle: { fontFamily: fonts.mono },   // SIN fontWeight (§0.3)
  }}
>
  <Stack.Screen name="Home" component={HomeScreen} options={{ headerShown: false }} />
  <Stack.Screen name="Dashboard" component={DashboardScreen} options={({ route }) => ({ title: route.params.sensor.name })} />
  <Stack.Screen name="Devices" component={DevicesScreen} options={{ title: 'Dispositivos' }} />
  <Stack.Screen name="Diagnostic" component={DiagnosticProbeScreen} options={{ title: 'Diagnóstico BLE' }} />
</Stack.Navigator>
```

**Nada más cambia** (nombres de pantalla, componentes, títulos, la función `options` de Dashboard — todo se conserva verbatim).

---

## 6. Contrato de tests (Tests) — testIDs, textos y aserciones exactas

Idioma de aserción de color: `expect(node).toHaveStyle({ color: colors.X })` / `{ backgroundColor: colors.X }` importando `import { colors, fonts } from '@/theme/tokens'` en cada test. Los tests son **aditivos**: los casos existentes de cada suite se conservan intactos (ninguno asERTa color hoy → no colisionan).

### 6.1 `DevicesScreen.test.tsx` (AÑADIR casos CA1) — patrón de mocks existente (store + `ble_scanner` + `device_api`, ver fichero)
- `getByText('Escanear dispositivos')` → `toHaveStyle({ color: colors.accent })`.
- `getByTestId('scan-button')` → `toHaveStyle({ backgroundColor: colors.accentDim })`.
- Sembrar `useDeviceStore.setState({ devices: [{ id:'device-1', address:'device-1', name:'Vgate iCar Pro', rssi:-45 }] })`:
  - `getByText('Vgate iCar Pro')` → `toHaveStyle({ color: colors.fg })`.
  - `getByText('-45 dBm')` → `toHaveStyle({ color: colors.muted })`.
  - `getByTestId('device-row-device-1')` → `toHaveStyle({ backgroundColor: colors.surface2 })` (no seleccionada).
- Fila seleccionada: además `selectedDevice: {...device-1}` → `getByTestId('device-row-device-1')` `toHaveStyle({ backgroundColor: colors.accentDim })`; y `getByText('Desconectado')` (status del device seleccionado) `toHaveStyle({ color: colors.accent })`.
- Estado vacío (store `devices: []`): `getByText('Ningún dispositivo encontrado todavía.')` → `toHaveStyle({ color: colors.muted })`.
- Error: reproducir el caso existente `mockConnect.mockRejectedValue(new Error('Connection timeout'))` + press fila → `getByText('Connection timeout')` `toHaveStyle({ color: colors.danger })`.

### 6.2 `DashboardScreen.test.tsx` (AÑADIR casos CA2) — reutiliza fake timers + mocks existentes
- Éxito (`mockGetSensorReading.mockResolvedValue(baseReading)`, `advanceTimersByTime(600)`):
  - `getByTestId('dashboard-title')` → `toHaveStyle({ color: colors.fg })`.
  - `getByText('Estado: OK')` → `toHaveStyle({ color: colors.muted })` (el nodo status; el texto combinado 'Estado: OK' lo hace alcanzable).
- Fallo → aparece reconnect (patrón CA7 existente, `mockRejectedValue`):
  - `getByTestId('reconnect-button')` → `toHaveStyle({ backgroundColor: colors.accentDim })`.
  - `getByText('Reconectar')` → `toHaveStyle({ color: colors.accent })`.

### 6.3 `DiagnosticProbeScreen.test.tsx` (AÑADIR casos CA3) — mocks existentes de `vgate_stack`
- Sin `selectedDevice` (address vacío → botón disabled):
  - `getByText('Diagnóstico BLE (RF7)')` → `toHaveStyle({ color: colors.fg })`.
  - `getByText('Dirección BLE (MAC)')` (label) → `toHaveStyle({ color: colors.muted })`.
  - `getByPlaceholderText('AA:BB:CC:DD:EE:FF')` → `toHaveStyle({ borderColor: colors.borderStrong, color: colors.fg })`.
  - `getByTestId('probe-button')` → `toHaveStyle({ backgroundColor: colors.surface2 })` (disabled).
  - `getByText('Leer IDE00193')` → `toHaveStyle({ color: colors.accent })`.
- Con `selectedDevice` + `mockReadDataByIdentifier.mockResolvedValue(Buffer.from([0x18]))` + press (reutiliza el caso de éxito existente):
  - `getByTestId('probe-button')` → `toHaveStyle({ backgroundColor: colors.accentDim })` (habilitado).
  - `getByTestId('probe-result')` → `toHaveStyle({ backgroundColor: colors.successDim })`.
  - `getByText('Resultado')` → `toHaveStyle({ color: colors.success })`.
  - `getByTestId('probe-result-value')` → `toHaveStyle({ color: colors.fg })`.
  - `getByTestId('probe-result-raw')` → `toHaveStyle({ color: colors.muted })`.
- Error (`mockConnect.mockRejectedValue(...)`, patrón existente): `getByTestId('probe-error')` → `toHaveStyle({ color: colors.danger })`.

### 6.4 `AlertBanner.test.tsx` (**NUEVO** — CA4) — no requiere mocks
```tsx
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import { colors } from '@/theme/tokens';
import { AlertBanner } from './AlertBanner';
```
- `severity="Warning"`: `render(<AlertBanner visible message="x" severity="Warning" />)` → `getByTestId('alert-banner')` `toHaveStyle({ backgroundColor: colors.warn })`.
- `severity="Error"`: → `toHaveStyle({ backgroundColor: colors.danger })`.
- default (omitir `severity`): → `toHaveStyle({ backgroundColor: colors.danger })`.
- `visible={false}`: `queryByTestId('alert-banner')` === `null`.
- (opcional) texto: `getByText('x')` → `toHaveStyle({ color: colors.bg })`.

### 6.5 `RootNavigator.test.tsx` (**NUEVO** — CA5) — verificación a nivel de módulo (React Navigation no es testeable por testID)
Mock de `createNativeStackNavigator` que captura las props pasadas a `Navigator`/`Screen`:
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
// (opcional) mockear los 4 módulos de pantalla a () => null para aislar el árbol:
// jest.mock('@/screens/HomeScreen', () => ({ HomeScreen: () => null })); ...idem los otros 3.

import { RootNavigator } from './RootNavigator';

it('temati­za el header nativo (CA5)', () => {
  render(<RootNavigator />);
  expect(navProps.screenOptions.headerStyle.backgroundColor).toBe(colors.surface);
  expect(navProps.screenOptions.headerTintColor).toBe(colors.fg);
  expect(navProps.screenOptions.headerTitleStyle.fontFamily).toBe(fonts.mono);
});
it('Home conserva el header oculto', () => {
  render(<RootNavigator />);
  expect(screens.Home.options.headerShown).toBe(false);
});
```
Nota: como `Screen` mock devuelve `null`, los componentes reales de pantalla no se renderizan (solo se importan a nivel de módulo, ya cubierto por otros tests). El mock opcional de los módulos de pantalla evita evaluar sus árboles; recomendado pero no imprescindible.

---

## 7. Plan fichero-por-fichero (disjunto)

| Fichero | Acción | Responsable |
|---|---|---|
| `packages/mobile/src/screens/DevicesScreen.tsx` | MODIFICADO — §1 (+testIDs `scan-button`, `device-row-*`) | Dev |
| `packages/mobile/src/screens/DashboardScreen.tsx` | MODIFICADO — §2 (solo su `StyleSheet` + bg ScrollView) | Dev |
| `packages/mobile/src/screens/DiagnosticProbeScreen.tsx` | MODIFICADO — §3 (+testID `probe-button`, +`placeholderTextColor`) | Dev |
| `packages/mobile/src/components/AlertBanner.tsx` | MODIFICADO — §4 | Dev |
| `packages/mobile/src/navigation/RootNavigator.tsx` | MODIFICADO — §5 (`screenOptions`) | Dev |
| `packages/mobile/src/screens/DevicesScreen.test.tsx` | AÑADIR casos CA1 (§6.1) | Tests |
| `packages/mobile/src/screens/DashboardScreen.test.tsx` | AÑADIR casos CA2 (§6.2) | Tests |
| `packages/mobile/src/screens/DiagnosticProbeScreen.test.tsx` | AÑADIR casos CA3 (§6.3) | Tests |
| `packages/mobile/src/components/AlertBanner.test.tsx` | **NUEVO** — CA4 (§6.4) | Tests |
| `packages/mobile/src/navigation/RootNavigator.test.tsx` | **NUEVO** — CA5 (§6.5) | Tests |
| **`theme/tokens.ts`, `Gauge/LineChart/BooleanIndicator`, resto de `*.test.*`** | **SIN TOCAR** (CA6: 161 tests siguen verdes) | — |

Sin import circular: los 5 fuentes importan solo de `@/theme/tokens` + libs ya usadas; direccionalidad única. Tests y Dev no comparten ningún fichero.

---

## 8. Riesgos + mitigación
1. **Nodos Pressable no alcanzables por texto (CA1/CA3)** → se añaden `testID` mínimos (`scan-button`, `device-row-*`, `probe-button`); sin ellos CA1/CA3 no podrían asertar el fondo de los botones/filas.
2. **Fondo oscuro del Dashboard vs widgets de 0026 (§0.2)** → transitorio aceptado; alternativa de diferir el fondo documentada.
3. **`headerTitleStyle.fontFamily` sin efecto si la fuente no carga (§0.3)** → `App.tsx` ya carga `fonts.mono`; degradación silenciosa a fuente de sistema si fallara (no rompe). NO combinar con `fontWeight`.
4. **Contraste de texto en banner/tarjeta (§0.1)** → texto oscuro (`colors.bg`) en banner; en la tarjeta de resultado, `fg`/`success`/`muted` sobre `successDim` translúcido (verde tenue sobre `bg`), todos legibles; CA7 manual confirma.
5. **Regresión de suite** → cambios solo de estilo + testIDs; ningún test existente asERTa color ni depende de los nuevos testIDs. Los casos nuevos son aditivos.
