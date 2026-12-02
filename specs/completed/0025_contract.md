# SPEC 0025 — Contrato de Arquitectura (Sistema de diseño Revlink + shell de navegación, mobile)

Puerto a `packages/mobile` (React Native/Expo) del sistema de diseño de la SPEC 0018 (web). Presentación pura; cero lógica de dominio nueva salvo la re-exposición documentada en §0.2. Contrato exacto para que **Tests y Dev trabajen en paralelo sobre ficheros disjuntos (tests co-localizados `*.test.tsx` vs `src/`) con verde-a-la-primera**.

Convenciones confirmadas contra el código real de `packages/mobile` (no supuestas):
- **Tests co-localizados**: `jest.config.js` tiene `roots: ['<rootDir>/src']`, `testMatch: ['**/*.test.tsx','**/*.test.ts']`. Cada test va junto al fichero que prueba (`.test.tsx`). NO existe `tests/unit/`.
- `preset: 'jest-expo'`, `coverageThreshold` global 80% en statements/branches/functions/lines. `collectCoverageFrom: ['src/**/*.{ts,tsx}', ...]` con exclusiones de SPEC 0024. **Los componentes nuevos de esta SPEC (tokens, AppHeader, HealthCard) NO se excluyen → deben quedar cubiertos por sus tests.**
- Alias `@/*` → `packages/mobile/src/*` en `tsconfig.json`, `babel.config.js`, `jest.config.js`.
- `connectionStatus` vive en `useDeviceStore` (`'connected' | 'disconnected' | 'connecting'`). Los componentes de presentación lo reciben **por prop** (patrón ya usado por `VehicleInfoCard`), NO acceden al store adentro (SRP/testabilidad).
- `react-native-svg@13.9.0`, `expo-splash-screen`, `expo-status-bar` YA son deps. `expo-font` y `@expo-google-fonts/*` **NO están instalados** (verificado: `node_modules/expo-font` ausente).

---

## 0. Hallazgos críticos que Tests DEBE resolver (colisiones RF ↔ CA8)

### 0.1 Tests existentes que asertan la superficie ANTIGUA del scaffold — se REESCRIBEN (no "se mantienen verdes tal cual")

CA8 exige "116/116 + los nuevos, todos verdes". Pero **dos** ficheros de test existentes asertan exactamente la UI que esta SPEC rediseña. Son análogos directos al hallazgo §0 de la SPEC 0018 (`'Coche'` aserido rompía RF2). No son regresiones: son actualizaciones legítimas del contrato de esos dos componentes, responsabilidad de Tests.

**`src/screens/HomeScreen.test.tsx` (REESCRITO por Tests):** las siguientes aserciones dejan de ser válidas y se sustituyen (ver §7 para las nuevas):
- `getByTestId('home-welcome')` / `getByText('Bienvenido a Coche')` → el welcome desaparece; lo sustituye la marca del `AppHeader` ("DeepDeepCar").
- `getByText('Estado: disconnected' | 'Estado: connected' | 'Estado: connecting')` → el texto `Estado: <x>` desaparece de `VehicleInfoCard` (lo sustituye el badge, §4).
- `getByTestId('home-devices-button')` → sustituido por la quick-action `home-action-pair` (navega a Devices igual).

  Aserciones que **SÍ sobreviven sin cambio** (Dev debe preservar estos testIDs/comportamiento): `sensor-menu-item-IDE00193/IDE00201/IDE00202`, navegación a `Dashboard` con `SENSOR_CATALOG[0]`, y `home-diagnostic-button` → `navigation.navigate('Diagnostic')` (ver §6, decisión de reachability).

**`src/components/VehicleInfoCard.test.tsx` (REESCRITO por Tests):**
- `getByText('Seat Ibiza 6F')` y `getByText('MQB A0')` → **SOBREVIVEN** (Dev los mantiene como nodos `Text` propios, §4). CA3.
- `getByText('Estado: disconnected')` → **se elimina**; sustituido por el badge (`vehicle-link-badge-label` = `'Sin enlace'`, §4).
- `getByTestId('vehicle-3d-placeholder')` + `getByText('Modelo 3D — próximamente')` → **SOBREVIVEN** (Dev mantiene `<Vehicle3D />` dentro del card, §4).

**Todos los demás ficheros de test (los 20 restantes) NO se tocan y siguen verdes.** En particular `useConnection.test.ts` (6 tests, §0.2), `SensorMenu.test.tsx`, `DevicesScreen.test.tsx`, `DiagnosticProbeScreen.test.tsx`, `Vehicle3D.test.tsx`, `Gauge/BooleanIndicator`, la infra BLE/UDS de 0024, etc.

> **Trampa principal (sin esto no hay verde-a-la-primera):** Dev NO debe intentar conservar las aserciones viejas de esos dos ficheros; Tests las reescribe. Y Tests NO debe reescribir ningún otro fichero.

### 0.2 `useConnection` no expone disparador imperativo para CA6 — se re-expone `reconnect` (comportamiento de montaje preservado)

CA6 exige que la quick-action "Conectar/Reconectar" **invoque la función real de `useConnection`** (mock verificado), sin `setTimeout`. Hoy `useConnection(): { error }` corre `reconnect()` **solo en `useEffect` de montaje** — no hay función invocable.

**Resolución (Dev):** refactor mínimo que expone `reconnect` **conservando byte-a-byte el comportamiento observable de montaje** (los 6 tests de `useConnection.test.ts` quedan intactos y verdes). Ver la firma exacta en §5.3. Es re-exposición de lógica existente, NO lógica de dominio nueva (delta documentado, no parche silencioso).

---

## 1. Tabla de conversión oklch → sRGB (RF1) — método verificable

**Método (reproducible por Dev y Tests de forma independiente):** OKLCh → OKLab (`a = C·cos(h°)`, `b = C·sin(h°)`) → sRGB lineal con las matrices canónicas de Björn Ottosson → gamma sRGB → **clamp por canal a [0,1]** (no gamut-mapping por reducción de croma; clamp simple) → `round(×255)`. `L%` se divide entre 100. Script de referencia (Node, sin dependencias) — produce EXACTAMENTE los valores de la tabla:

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

**Tabla de valores exactos (oráculo vinculante — Dev y Tests usan ESTOS, no recalculan a ojo):**

| Token CSS | oklch | hex | rgb |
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

**Tokens con alfa** (RN soporta strings `rgba()`; se usan como canónicos por claridad, no 8-digit hex):

| Token CSS | Fórmula | Valor RN (canónico) |
|---|---|---|
| `--border` | `oklch(100% 0 0 / 8%)` | `rgba(255,255,255,0.08)` |
| `--border-strong` | `oklch(100% 0 0 / 14%)` | `rgba(255,255,255,0.14)` |
| `--accent-dim` | accent @14% | `rgba(0,214,215,0.14)` |
| `--accent-line` | accent @55% | `rgba(0,214,215,0.55)` |
| `--success-dim` | success @14% | `rgba(81,198,114,0.14)` |
| `--warn-dim` | warn @14% | `rgba(240,177,53,0.14)` |
| `--danger-dim` | danger @14% | `rgba(241,68,69,0.14)` |

> Nota: el clamp por canal lleva `--accent` R a 0 (fuera de gamut sRGB en 195°); es intencional y determinista. Estos son colores de UI oscura decorativa; no se aplica gamut-mapping.

---

## 2. `src/theme/tokens.ts` (NUEVO — Dev) — forma exportada exacta

```ts
/** Paleta Revlink convertida de oklch() a sRGB (SPEC 0025 §1). Valores exactos, no aproximados. */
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

/** Escala de espaciado (px). */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
} as const;

/** Radios de borde. `md`/`sm` portan --radius/--radius-sm; `pill` para píldoras. */
export const radii = {
  sm: 9,
  md: 14,
  pill: 999,
} as const;

/** Nombres de familia tipográfica (coinciden con los exports de @expo-google-fonts). */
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

Sin `default export`. Sin `any`. Los nombres de clave son estables (Tests los aserta uno a uno).

---

## 3. `src/components/AppHeader.tsx` (NUEVO — Dev) — header + pill + menú

### 3.1 Constantes exportadas (oráculos puros para Tests)

```ts
import type { ConnectionStatus } from '@/store/device_store';

/** Etiquetas del pill de conexión por estado (portadas de topnav.js CONN_PILL_LABELS). */
export const CONN_PILL_LABELS: Record<ConnectionStatus, string> = {
  connected: 'Conectado · OBD-II',
  connecting: 'Sincronizando…',
  disconnected: 'Sin enlace',
};

/** Color del punto/icono del pill por estado. */
export const CONN_PILL_COLORS: Record<ConnectionStatus, string> = {
  connected: colors.success,     // #51c672
  connecting: colors.warn,       // #f0b135
  disconnected: colors.muted,    // #87909c
};

/** Destinos de navegación del menú. */
export type HeaderNavTarget = 'Home' | 'Devices' | 'TelemetryAdvanced' | 'Settings';

export interface HeaderMenuItem {
  key: HeaderNavTarget;
  label: string;
  /** true = placeholder sin pantalla destino aún (Fases 3-4 del roadmap). */
  placeholder: boolean;
}

/** Los 4 enlaces del menú, en orden. "Cerrar sesión" se renderiza aparte, deshabilitado. */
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
  /** Estado de conexión real (HomeScreen lo lee del store y lo pasa). */
  connectionStatus: ConnectionStatus;
  /**
   * Se invoca al pulsar un enlace del menú. HomeScreen decide el efecto:
   * 'Devices' → navega; 'Home' → cierra (ya estás en Home); 'TelemetryAdvanced'
   * y 'Settings' → no-op (placeholder). El menú se cierra siempre tras pulsar.
   */
  onNavigate: (target: HeaderNavTarget) => void;
}

export function AppHeader({ connectionStatus, onNavigate }: AppHeaderProps): React.JSX.Element;
```

### 3.3 Estructura renderizada exacta (testIDs y textos load-bearing)

- `<View testID="app-header">` (fondo `colors.surface`, borde inferior `colors.border`, `flexDirection:'row'`, `alignItems:'center'`, `justifyContent:'space-between'`), envuelto por `react-native-safe-area-context` `SafeAreaView` edges `['top']` (evita solape con la status bar).
  - **Marca** (izquierda): `<View>`:
    - `<Text testID="app-header-brand" style={{fontFamily: fonts.display, color: colors.fg}}>DeepDeepCar</Text>`
    - `<Text testID="app-header-tag" style={{fontFamily: fonts.mono, color: colors.accent}}>TELEMETRÍA OBD</Text>`
  - **Pill de conexión** (centro/derecha): `<View testID="conn-pill" accessibilityRole="text" accessibilityLabel={`Estado de conexión: ${CONN_PILL_LABELS[connectionStatus]}`}>`:
    - `<View testID="conn-pill-dot" style={{backgroundColor: CONN_PILL_COLORS[connectionStatus], width:6, height:6, borderRadius:radii.pill}} />`
    - `<Text testID="conn-pill-label" style={{color: colors.fg}}>{CONN_PILL_LABELS[connectionStatus]}</Text>`
  - **Trigger del menú** (derecha): `<Pressable testID="header-menu-trigger" accessibilityRole="button" accessibilityLabel="Abrir menú" onPress={() => setMenuOpen(true)}>` con avatar `<Text>DC</Text>` (color `colors.accent`, fondo `colors.accentDim`).
- **Menú desplegable** — renderizado condicional `menuOpen && (…)` (NO `Modal`, para simplicidad de test bajo jest-expo). `useState<boolean>` local `menuOpen`.
  - `<Pressable testID="header-menu-backdrop" onPress={() => setMenuOpen(false)} style={StyleSheet.absoluteFill}>` (backdrop translúcido).
  - `<View testID="header-menu">` (panel `colors.surface2`, borde `colors.borderStrong`, `radii.sm`), posición absoluta bajo el trigger. Contenido:
    - Por cada `item` de `HEADER_MENU_ITEMS`:
      `<Pressable testID={`header-menu-item-${item.key}`} accessibilityRole="button" onPress={() => { setMenuOpen(false); onNavigate(item.key); }}>`
        `<Text style={{color: colors.fg}}>{item.label}</Text>`
        `{item.placeholder && <Text testID={`header-menu-item-${item.key}-note`} style={{color: colors.muted}}>Próximamente</Text>}`
    - Cerrar sesión (deshabilitado, sin destino — no hay auth):
      `<View testID="header-menu-logout" accessibilityRole="button" accessibilityState={{ disabled: true }}>`
        `<Text style={{color: colors.danger, opacity: 0.5}}>Cerrar sesión</Text>`

**Reglas de test (AppHeader.test.tsx):**
- CA2: renderizar `<AppHeader connectionStatus={s} onNavigate={jest.fn()} />` con `s ∈ {connected, connecting, disconnected}`; aserción primaria `getByTestId('conn-pill-label').props.children === CONN_PILL_LABELS[s]`; aserción secundaria (color) `getByTestId('conn-pill-dot')` `toHaveStyle({ backgroundColor: CONN_PILL_COLORS[s] })`.
- CA7: press `header-menu-trigger` → abre; aserción de presencia de los 4 `header-menu-item-*` + `header-menu-logout` con `accessibilityState.disabled === true`; luego press `header-menu-item-Devices` → `expect(onNavigate).toHaveBeenCalledWith('Devices')`.

---

## 4. `src/components/VehicleInfoCard.tsx` (MODIFICADO — Dev) — hero rediseñado

**Props: SIN CAMBIOS** respecto al fichero actual (mantiene compatibilidad con el call-site de HomeScreen):

```ts
export interface VehicleInfoCardProps {
  vehicle: string;            // 'Seat Ibiza 6F'
  platform: string;          // 'MQB A0'
  connectionStatus: ConnectionStatus;
}
```

**Constantes exportadas (oráculo para Tests):**
```ts
/** Etiquetas del badge de enlace del hero (portadas de topnav.js HERO_BADGE_LABELS). */
export const HERO_BADGE_LABELS: Record<ConnectionStatus, string> = {
  connected: 'Enlace activo',
  connecting: 'Sincronizando…',
  disconnected: 'Sin enlace',
};

/** Color del badge por estado. */
export const HERO_BADGE_COLORS: Record<ConnectionStatus, string> = {
  connected: colors.success,
  connecting: colors.warn,
  disconnected: colors.muted,
};
```

**Estructura renderizada exacta:**
- `<View testID="vehicle-info-card">` (fondo `colors.surface`, borde `colors.borderStrong`, `radii.md`, padding `spacing.xl`):
  - **Badge de enlace** (arriba): `<View testID="vehicle-link-badge">`:
    - `<View testID="vehicle-link-badge-dot" style={{backgroundColor: HERO_BADGE_COLORS[connectionStatus], ...}} />`
    - `<Text testID="vehicle-link-badge-label" style={{color: HERO_BADGE_COLORS[connectionStatus]}}>{HERO_BADGE_LABELS[connectionStatus]}</Text>`
  - `<Vehicle3D />` — **se conserva** (preserva `vehicle-3d-placeholder` + copy 'Modelo 3D — próximamente' de SPEC 0009).
  - Eyebrow: `<Text style={{fontFamily: fonts.mono, color: colors.accent}}>VEHÍCULO</Text>`
  - `<Text testID="vehicle-name" style={{fontFamily: fonts.displayBold, color: colors.fg}}>{vehicle}</Text>` ← nodo `Text` propio, texto = `'Seat Ibiza 6F'` (CA3).
  - **Meta chips** (`flexDirection:'row'`, `flexWrap:'wrap'`):
    - Chip Plataforma: `<View style={chip}><Text style={{color: colors.muted}}>Plataforma</Text><Text testID="vehicle-platform" style={{color: colors.fg}}>{platform}</Text></View>` ← `platform` en `Text` propio, texto = `'MQB A0'` (CA3).
    - Chip VIN: `<Text style={{color: colors.muted}}>VIN</Text><Text style={{color: colors.fg}}>—</Text>`
    - Chip Matrícula: `<Text style={{color: colors.muted}}>Matrícula</Text><Text style={{color: colors.fg}}>—</Text>`

**El texto `Estado: <status>` NO se renderiza.** (Su sustituto es el badge.)

**Reglas de test (VehicleInfoCard.test.tsx REESCRITO):**
- `getByText('Seat Ibiza 6F')`, `getByText('MQB A0')`, `getByTestId('vehicle-3d-placeholder')`, `getByText('Modelo 3D — próximamente')` → presentes (CA3 + SPEC 0009).
- Por cada estado `s`: `getByTestId('vehicle-link-badge-label').props.children === HERO_BADGE_LABELS[s]`.
- Aserción negativa opcional: `queryByText('Estado: disconnected') === null`.

---

## 5. `src/screens/HomeScreen.tsx` (MODIFICADO — Dev) — composición

### 5.1 Constantes locales (exactas)

```ts
const VEHICLE = 'Seat Ibiza 6F';   // ya existente, se mantiene
const PLATFORM = 'MQB A0';         // ya existente, se mantiene

/** Definiciones de las 2 health cards (no hay DID real → nodata permanente). */
const HEALTH_CARD_DEFS = [
  { testID: 'health-card-battery', label: 'Voltaje de batería', unit: 'V' },
  { testID: 'health-card-coolant', label: 'Temperatura del refrigerante', unit: '°C' },
] as const;

/** Etiqueta del botón conectar según estado. */
function connectActionLabel(status: ConnectionStatus): string {
  return status === 'connected' ? 'Dispositivo conectado' : 'Reconectar dispositivo';
}
```

### 5.2 Composición (orden exacto, dentro de `<View testID="home-screen" style={{flex:1, backgroundColor: colors.bg}}>`):

1. `<AppHeader connectionStatus={connectionStatus} onNavigate={handleNavigate} />`
2. `<ScrollView testID="home-scroll" contentContainerStyle={{padding: spacing.lg, gap: spacing.lg}}>`:
   1. `<VehicleInfoCard vehicle={VEHICLE} platform={PLATFORM} connectionStatus={connectionStatus} />`
   2. **Health cards** (2): `HEALTH_CARD_DEFS.map(def => <HealthCard key={def.testID} testID={def.testID} label={def.label} unit={def.unit} state="nodata" />)`
   3. **Quick actions** (3, sección `<View testID="home-quick-actions">`):
      - `home-action-connect` (primary) — ver §5.3.
      - `home-action-pair` (ghost) — `onPress={() => navigation?.navigate('Devices')}`. Label `'Emparejar nuevo dispositivo'`, sub `'Escanea y conecta un adaptador OBD-II'`.
      - `home-action-clear-dtc` (danger, **deshabilitado**) — `disabled`, `accessibilityState={{ disabled: true }}`. Label `'Borrar códigos DTC'`; nota accesible/visible `<Text testID="home-action-clear-dtc-note">Requiere lectura/borrado de DTC (Modo 03/04 UDS), no implementado todavía</Text>` (CA5).
   4. **Panel de alertas** (`<View testID="home-alerts-panel">`, RF7):
      - Cabecera `<Text>Alertas recientes del motor</Text>` + `<Text testID="home-alerts-count">0</Text>`.
      - `<Text testID="home-alerts-empty">Sin códigos activos. Todo en rango.</Text>`
   5. **`<SensorMenu sensors={SENSOR_CATALOG} onSelect={handleSelect} />`** — se conserva (preserva `sensor-menu-item-*` + navegación a Dashboard, SPEC 0008).
   6. **Enlace Diagnóstico BLE** (utilidad, ver §6): `<Pressable testID="home-diagnostic-button" onPress={() => navigation?.navigate('Diagnostic')}><Text>Diagnóstico BLE (RF7)</Text></Pressable>` — **testID conservado** para no romper su test existente y mantener `DiagnosticProbeScreen` accesible.

`handleSelect` sin cambios (`navigation?.navigate('Dashboard', { sensor })`).

`handleNavigate` (mapea el menú del header):
```ts
const handleNavigate = (target: HeaderNavTarget): void => {
  if (target === 'Devices') navigation?.navigate('Devices');
  // 'Home' → no-op (ya en Home). 'TelemetryAdvanced'/'Settings' → placeholder, no-op (Fases 3-4).
};
```

`HomeScreen` sigue aceptando `navigation` opcional (`Partial<HomeScreenProps>`) para montar en tests sin navegador.

### 5.3 Quick-action Conectar (CA6) — cableado exacto

```ts
const connectionStatus = useDeviceStore((s) => s.connectionStatus);
const { reconnect } = useConnection();   // ← useConnection re-exporta reconnect (§0.2)
// ...
<Pressable
  testID="home-action-connect"
  accessibilityRole="button"
  onPress={() => { void reconnect(); }}
>
  <Text testID="home-action-connect-label">{connectActionLabel(connectionStatus)}</Text>
</Pressable>
```

- **NO** hay `setTimeout` ni simulación. `reconnect()` corre la lógica real (getSavedDevices + BLEScanner + store), que actualiza `connectionStatus` → refleja en el pill del header y el badge del hero automáticamente vía prop.
- **Test (HomeScreen.test.tsx):** `jest.mock('@/hooks/useConnection', () => ({ useConnection: () => ({ error: null, reconnect: mockReconnect }) }))`; press `home-action-connect` → `expect(mockReconnect).toHaveBeenCalled()`. (Mockear el módulo hook aísla a HomeScreen de la implementación real; `useConnection.test.ts` prueba la real por separado.)

### 5.4 `src/hooks/useConnection.ts` (MODIFICADO — Dev) — firma exacta que preserva los 6 tests de montaje

```ts
export interface UseConnectionResult {
  error: Error | null;
  reconnect: () => Promise<void>;   // ← NUEVO
}

export function useConnection(): UseConnectionResult {
  const [error, setError] = useState<Error | null>(null);
  const setConnectionStatus = useDeviceStore((s) => s.setConnectionStatus);
  const setConnectedDeviceName = useDeviceStore((s) => s.setConnectedDeviceName);

  // Cuerpo IDÉNTICO al actual, parametrizando la señal de cancelación.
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

- El comportamiento de **montaje** (auto-reconnect + guard `cancelled` en cleanup) es idéntico → los 6 tests de `useConnection.test.ts` quedan verdes **sin tocarlos**.
- `reconnect()` (para el botón) corre con `isCancelled = () => false` (una llamada explícita del usuario nunca se auto-cancela).

---

## 6. `src/components/HealthCard.tsx` (NUEVO — Dev) — estado `nodata`

### 6.1 Props

```ts
export type HealthState = 'ok' | 'warn' | 'danger' | 'nodata';

export interface HealthCardProps {
  /** Requerido: raíz testID; sub-elementos derivan `${testID}-value` / `-status` / `-bar-fill`. */
  testID: string;
  label: string;
  /** Valor a mostrar; en 'nodata' se ignora y se pinta '—'. */
  value?: string;
  unit?: string;
  /** Por defecto 'nodata'. */
  state?: HealthState;
  /** Relleno de barra 0..1; por defecto 0. En 'nodata' siempre 0. */
  fraction?: number;
}

export function HealthCard(props: HealthCardProps): React.JSX.Element;
```

### 6.2 Constantes exportadas

```ts
/** Texto del chip de estado por estado. */
export const HEALTH_STATUS_LABELS: Record<HealthState, string> = {
  ok: 'OK', warn: 'Aviso', danger: 'Crítico', nodata: 'Sin datos',
};

/** Color del chip por estado. 'nodata' → muted (sin color de alarma). */
export const HEALTH_STATUS_COLORS: Record<HealthState, string> = {
  ok: colors.success, warn: colors.warn, danger: colors.danger, nodata: colors.muted,
};
```

### 6.3 Contrato de render (con `state='nodata'`, que es como lo usa HomeScreen)

- `<View testID={testID}>` (fondo `colors.surface`, borde `colors.border`, `radii.md`, padding `spacing.lg`):
  - Cabecera: `<Text style={{color: colors.muted}}>{label}</Text>` + chip `<Text testID={`${testID}-status`} style={{color: HEALTH_STATUS_COLORS[state]}}>{HEALTH_STATUS_LABELS[state]}</Text>`.
  - Valor: `<Text testID={`${testID}-value`} style={{fontFamily: fonts.mono, color: colors.fg}}>{state === 'nodata' ? '—' : (value ?? '—')}</Text>`.
    - Unidad: renderizada **solo** si `state !== 'nodata'` y hay `unit` (en nodata NO se muestra unidad).
  - Barra: `<View style={track}><View testID={`${testID}-bar-fill`} style={{width: `${(state === 'nodata' ? 0 : (fraction ?? 0)) * 100}%`, backgroundColor: colors.accent}} /></View>`.

**Reglas de test (HealthCard.test.tsx) — CA4:**
- `<HealthCard testID="hc" label="Voltaje de batería" unit="V" state="nodata" />`:
  - `getByTestId('hc-value').props.children === '—'` (sin número).
  - `getByTestId('hc-status').props.children === 'Sin datos'`.
  - `getByTestId('hc-bar-fill')` `toHaveStyle({ width: '0%' })`.
  - `queryByText('V') === null` (unidad oculta en nodata).
- (Parametrización futura, opcional) `state='ok'`, `value='12.4'`, `unit='V'`, `fraction=0.8` → value '12.4', status 'OK', chip color success, barra 80%.

---

## 7. Reescritura de los tests colisionantes (Tests) — nuevo contrato

### `src/components/VehicleInfoCard.test.tsx` (REESCRITO)
Cubre CA3 + badge. Ver §4 "Reglas de test". Sin `Estado:`.

### `src/screens/HomeScreen.test.tsx` (REESCRITO)
Reset de store en `afterEach` (igual que hoy). Casos:
1. Monta sin crash; `getByTestId('home-screen')`.
2. `AppHeader` presente: `getByText('DeepDeepCar')` (marca, sustituye al welcome).
3. **CA2 vía composición**: `useDeviceStore.setState({connectionStatus:'connected'})` → `getByTestId('conn-pill-label').props.children === 'Conectado · OBD-II'`; idem 'connecting'/'disconnected'.
4. Health cards nodata: `getByTestId('health-card-battery-value').props.children === '—'`, `getByTestId('health-card-coolant-status').props.children === 'Sin datos'`.
5. **CA6**: mock de `@/hooks/useConnection` → press `home-action-connect` → `mockReconnect` llamado; y aserción de que NO se usa timer (`jest.useFakeTimers` no necesario; basta con verificar la llamada directa).
6. **CA5**: `getByTestId('home-action-clear-dtc').props.accessibilityState.disabled === true` + `getByTestId('home-action-clear-dtc-note')` presente con el texto exacto.
7. Pair: press `home-action-pair` con `navigation={{navigate: jest.fn()}}` → `navigate('Devices')`.
8. RF7 alertas: `getByTestId('home-alerts-empty').props.children === 'Sin códigos activos. Todo en rango.'`.
9. **Conservados de SPEC 0008/0024**: `sensor-menu-item-IDE00193/IDE00201/IDE00202` presentes; press IDE00193 → `navigate('Dashboard', {sensor: SENSOR_CATALOG[0]})`; press `home-diagnostic-button` → `navigate('Diagnostic')`.

### Ficheros de test NUEVOS (Tests)
- `src/theme/tokens.test.ts` — asertar CADA valor de `colors` (§2) uno a uno + presencia de `spacing`/`radii`/`fonts` con sus claves. **Ancla de CA1** (paleta convertida correcta).
- `src/components/AppHeader.test.tsx` — CA2 + CA7 (§3.3).
- `src/components/HealthCard.test.tsx` — CA4 (§6.3).

---

## 8. Carga de fuentes (RF2) — `src/App.tsx` (MODIFICADO — Dev), manual-verify

Aislado del árbol de tests: **ningún test importa `App.tsx`**, y los componentes referencian `fonts.*` como *strings* (RN cae a la fuente por defecto si no está cargada) → los tests no dependen de `@expo-google-fonts`. Esto es deliberado: la carga de fuentes es el único punto **manual-verify** (CA9-adjunto).

```tsx
import React, { useCallback } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts, Orbitron_700Bold, Orbitron_800ExtraBold } from '@expo-google-fonts/orbitron';
import { JetBrainsMono_400Regular, JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono';
import { RootNavigator } from '@/navigation/RootNavigator';

void SplashScreen.preventAutoHideAsync();   // a nivel de módulo, antes del componente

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
    return null;   // splash sigue visible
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

- `fontError` incluido en la guarda: si las webfonts fallan en cargar, la app arranca igual (con fallback) — no se queda en splash infinito.
- Los nombres de fuente cargados (`Orbitron_700Bold`, etc.) coinciden EXACTAMENTE con los strings de `fonts` en `tokens.ts`.

**Deps a añadir a `packages/mobile/package.json` → `dependencies`** (versiones alineadas con Expo SDK 49):
```json
"expo-font": "~11.4.0",
"@expo-google-fonts/orbitron": "^0.2.3",
"@expo-google-fonts/jetbrains-mono": "^0.2.3"
```
Dev ejecuta `npm install` en la raíz tras editar `package.json`. `@expo-google-fonts/*` ya está en la whitelist de `transformIgnorePatterns` de `jest.config.js` (verificado). **`app.json` NO requiere cambios** (los paquetes `@expo-google-fonts` se cargan por `useFonts`, sin config-plugin ni `expo-font` plugin en SDK 49). Si `npm install` no resolviese los paquetes en este entorno, es un blocker de build (no de tests); reportarlo, no falsear.

---

## 9. RF8 (scanlines) — **DIFERIDO explícitamente**

**Decisión (Arquitecto):** RF8 (overlay decorativo `scanlines` con `react-native-svg`) se **difiere** a una SPEC de pulido posterior. Justificación: valor puramente cosmético, verificable solo manualmente (no aporta a ninguna CA testeable), y su implementación correcta como overlay sobre `ScrollView` (posicionamiento absoluto, `pointerEvents="none"`, patrón `<Pattern>`/`repeating` en SVG nativo) añade riesgo de layout sin retorno en el presupuesto M — que ya carga fuentes custom + conversión de color + reescritura de 2 suites. La SPEC autoriza este diferimiento explícito (RF8 "evaluar si entra en el tamaño M … si el Arquitecto lo considera fuera de presupuesto, se difiere explícitamente … documentado como tal"). **No se omite en silencio: queda registrado aquí como trabajo pendiente para una SPEC futura de polish.**

---

## 10. Plan fichero-por-fichero (responsable)

| Fichero | Acción | Responsable |
|---|---|---|
| `packages/mobile/src/theme/tokens.ts` | **NUEVO** — colors/spacing/radii/fonts (§2) | Dev |
| `packages/mobile/src/components/AppHeader.tsx` | **NUEVO** — header + pill + menú (§3) | Dev |
| `packages/mobile/src/components/HealthCard.tsx` | **NUEVO** — health card nodata (§6) | Dev |
| `packages/mobile/src/components/VehicleInfoCard.tsx` | **MODIFICADO** — rediseño con tokens + badge; props sin cambios; conserva `<Vehicle3D />` (§4) | Dev |
| `packages/mobile/src/screens/HomeScreen.tsx` | **MODIFICADO** — compone AppHeader + hero + 2 HealthCard + 3 quick-actions + alerts + conserva SensorMenu + enlace Diagnóstico (§5) | Dev |
| `packages/mobile/src/hooks/useConnection.ts` | **MODIFICADO** — re-exporta `reconnect`, montaje preservado (§5.4) | Dev |
| `packages/mobile/src/App.tsx` | **MODIFICADO** — carga de fuentes + splash (§8, manual-verify) | Dev |
| `packages/mobile/package.json` | **MODIFICADO** — +`expo-font`, +`@expo-google-fonts/orbitron`, +`@expo-google-fonts/jetbrains-mono` (§8) | Dev |
| `packages/mobile/src/theme/tokens.test.ts` | **NUEVO** — valores exactos (§7, ancla CA1) | Tests |
| `packages/mobile/src/components/AppHeader.test.tsx` | **NUEVO** — CA2 + CA7 (§3.3) | Tests |
| `packages/mobile/src/components/HealthCard.test.tsx` | **NUEVO** — CA4 (§6.3) | Tests |
| `packages/mobile/src/components/VehicleInfoCard.test.tsx` | **REESCRITO** — CA3 + badge; sin `Estado:` (§4/§7) | Tests |
| `packages/mobile/src/screens/HomeScreen.test.tsx` | **REESCRITO** — composición + CA2/CA5/CA6/RF7 + conservados 0008/0024 (§7) | Tests |
| **Todos los demás `*.test.*` (20 ficheros)** | **SIN TOCAR** — deben seguir verdes (CA8) | — |

**NO se toca** `packages/backend/**` (referencia de diseño), `DevicesScreen.tsx` (solo destino de navegación; su restyle es Fase futura del roadmap — CA1 aplica solo a los ficheros que ESTA SPEC modifica: `HomeScreen.tsx` + `VehicleInfoCard.tsx`), ni `jest.config.js` (los componentes nuevos deben cubrirse, no excluirse).

---

## 11. Riesgos + mitigación (coste trivial)

1. **Tests viejos del scaffold (§0.1)** — la trampa principal (análoga a 0018 §0). Mitigación: los 2 ficheros se reescriben; los otros 20 no se tocan. Sin esto, no hay verde-a-la-primera.
2. **CA6 sin disparador en `useConnection` (§0.2)** — mitigación: re-exponer `reconnect` con montaje preservado; HomeScreen.test mockea el módulo hook. Coste: refactor de ~10 líneas, cero cambio observable en montaje.
3. **`@expo-google-fonts`/`expo-font` no instalados** — mitigación: carga aislada en `App.tsx` (ningún test lo importa); componentes usan strings de fuente (fallback nativo). Los tests pasan aunque los paquetes falten; solo el build de APK los necesita (manual-verify). Declararlos en `package.json` + `npm install`.
4. **Cobertura 80% sobre los nuevos** — tokens/AppHeader/HealthCard NO se excluyen de `collectCoverageFrom` → sus tests (§7) deben ejercer las ramas (los 3 estados del pill, los 4 estados de HealthCard, apertura/cierre de menú). Contemplado en las reglas de test.
5. **`MQB A0` / `Seat Ibiza 6F` como nodos concatenados** — CA3 rompería si van dentro de un `Text` con más texto. Mitigación: cada uno en su propio `Text` (§4). Reflejado en el contrato.
6. **Reachability de `DiagnosticProbeScreen`** — el rediseño elimina los botones sueltos del scaffold; para no dejar huérfana la pantalla del probe RF7 (SPEC 0024, ya enviada), se **conserva** el enlace `home-diagnostic-button` como utilidad en el cuerpo (§5.2.6). Decisión del Arquitecto (ver reporte); si el usuario prefiere moverlo al menú del header o retirarlo, es un ajuste de 1 línea.
7. **Menú como render condicional, no `Modal`** — evita quirks de portal de RN `Modal` bajo jest-expo; el test abre el menú con un press antes de consultar sus items (§3.3).

Sin import circular: `tokens.ts` no importa nada del proyecto; `AppHeader`/`HealthCard`/`VehicleInfoCard` importan `tokens` y tipos del store; `HomeScreen` importa los tres + `useConnection` + `SensorMenu`. Dirección única.
