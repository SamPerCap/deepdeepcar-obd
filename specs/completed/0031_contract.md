# CONTRATO SPEC 0031 — Orientation unlock + hero wireframe parity

**Agente Arquitecto — 2026-07-22.** Contrato exacto para Tests y Dev en paralelo (ficheros disjuntos: Tests toca SOLO `VehicleInfoCard.test.tsx`; Dev toca SOLO `app.json` y `VehicleInfoCard.tsx`). Tests escribe contra ESTE contrato, no contra código verde; Dev implementa EXACTAMENTE esta forma.

---

## 1. Resumen

Dos cambios de presentación pura, cero lógica, cero dependencias nuevas (Expo ^49 / RN ^0.72):

1. **RF1** — `packages/mobile/app.json`: `"orientation": "portrait"` → `"orientation": "default"` (Android sigue el sensor del sistema).
2. **RF3/RF4** — `packages/mobile/src/components/VehicleInfoCard.tsx`: la silueta wireframe pasa de caja separada de 140px (`resizeMode="contain"`, opacidad 1.0, antes del texto) a **capa de fondo absoluta a sangre completa** que reproduce `.hero-silhouette` de la web (`app.css:163-178`): cover, `opacity: 0.65`, `transform: [{ scaleX: -1.6 }, { scaleY: 1.6 }]` (mirror + escala), `pointerEvents="none"`, renderizada ANTES del badge/nombre/meta en el JSX (orden de hijos = orden de pintado en RN). Además, para reproducir la **composición** del `.hero-widget` web (`app.css:154-162`: `min-height: 260; overflow: hidden; justify-content: flex-end` con `.hero-badge` absoluto arriba-izquierda, `app.css:179-181`), la card gana `minHeight: 260`, `overflow: 'hidden'`, `justifyContent: 'flex-end'` y el badge se ancla absoluto arriba-izquierda — sin esto, al quitar la caja de 140px la card colapsaría a la altura del texto y la silueta no tendría lienzo, fallando la comparación visual de CA3.

**Todos los testID existentes se preservan** (RF4): `vehicle-info-card`, `vehicle-wireframe-container`, `vehicle-wireframe-image`, `vehicle-link-badge`, `vehicle-link-badge-dot`, `vehicle-link-badge-label`, `vehicle-name`, `vehicle-platform`.

Fidelidad no exigible en RN 0.72 sin dependencias (ya asumido por la SPEC, nota RF3): `object-position: 56% 50%` y `transform-origin: 51.5% 50%` no tienen equivalente — `resizeMode="cover"` centra a 50%/50% y el origen de transform de RN es el centro. Aproximación aceptada; se reevalúa tras CA3 si hace falta un `translateX` en un ciclo posterior.

---

## 2. Diff exacto de `packages/mobile/app.json`

Una sola línea (línea 6):

```diff
     "version": "0.1.0",
-    "orientation": "portrait",
+    "orientation": "default",
     "userInterfaceStyle": "automatic",
```

Nada más cambia en este fichero.

---

## 3. JSX final completo de `VehicleInfoCard.tsx`

Fichero completo tal cual debe quedar (imports, props, constantes exportadas `HERO_BADGE_LABELS`/`HERO_BADGE_COLORS` y `MetaChip` **sin cambios** — solo cambian el cuerpo del componente, su docstring y `styles`):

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

/** Chip de meta (label + valor) reutilizado en la fila de meta del hero. */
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
 * Hero del vehículo con paridad de composición web (SPEC 0031, porta
 * `.hero-widget`/`.hero-silhouette` de app.css:154-178): la silueta wireframe
 * es una capa de fondo absoluta a sangre completa (cover, opacity 0.65,
 * mirror+escala -1.6/1.6, pointerEvents none) pintada ANTES del badge, nombre
 * y meta-chips (orden de hijos = orden de pintado). Sustituye la caja de
 * imagen de 140px de SPEC 0025. Presentación pura.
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

**Puntos normativos del JSX (Dev no se desvía de esto):**
- Orden EXACTO de hijos de `vehicle-info-card`: `[0]` wireframe-container, `[1]` link-badge, `[2]` eyebrow (Text sin testID), `[3]` vehicle-name, `[4]` metaRow (View sin testID).
- `pointerEvents="none"` va como **prop** del View contenedor (no dentro del style — la variante de style existe pero la prop es la forma canónica y estable en RN 0.72, y es lo que asertan los tests).
- `resizeMode="cover"` va como **prop** del Image (igual que hoy va `"contain"`), no en el style.
- `opacity` y `transform` van en el **style del Image** (`styles.wireframeImage`), no en el contenedor.
- El array de transform es literal y en este orden: `[{ scaleX: -1.6 }, { scaleY: 1.6 }]`.

---

## 4. StyleSheet final completo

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

**Diff de estilos respecto al actual (justificación, mapeo web):**

| Estilo | Antes | Después | Referencia web |
|---|---|---|---|
| `card` | sin minHeight/overflow/justify | `+ position:'relative'`, `+ minHeight: 260`, `+ justifyContent: 'flex-end'`, `+ overflow: 'hidden'` | `.hero-widget` (`app.css:154-162`): `position:relative; overflow:hidden; min-height:260px; justify-content:flex-end` |
| `badge` | `alignSelf:'flex-start'`, `marginBottom: spacing.md` | `- alignSelf`, `- marginBottom`, `+ position:'absolute'`, `+ top: spacing.xl` (20), `+ left: spacing.xl` (20) | `.hero-badge` (`app.css:179-181`): `position:absolute; top:22px; left:32px` (alineado con el padding de la card, aquí `spacing.xl`) |
| `wireframeContainer` | `width:'100%', height:140, borderRadius: radii.md, overflow:'hidden', backgroundColor: colors.surface2` | `position:'absolute', top:0, left:0, right:0, bottom:0` (equivalente RN de `inset:0`; **desaparecen** height, borderRadius, overflow y backgroundColor propios — el recorte lo hace la card) | `.hero-silhouette`: `position:absolute; inset:0` |
| `wireframeImage` | `width:'100%', height:'100%'` | `+ opacity: 0.65`, `+ transform: [{ scaleX: -1.6 }, { scaleY: 1.6 }]` | `.hero-silhouette`: `opacity:0.65; transform:scale(-1.6, 1.6)` |
| `eyebrow` | `marginTop: spacing.md` | `- marginTop` (existía para separarse de la caja de imagen, que ya no está en el flujo) | — |
| Resto (`badgeDot`, `badgeLabel`, `vehicle`, `metaRow`, `chip*`) | — | **sin cambios** | — |

Nota RN: `position: 'relative'` ya es el default de View en RN — se declara explícito por legibilidad y porque la SPEC (RF3) lo pide textualmente; no cambia comportamiento.

---

## 5. Cambios en `VehicleInfoCard.test.tsx`

### 5.1 Tests a ELIMINAR: **ninguno**

### 5.2 Tests a MODIFICAR: **ninguno**

Verificado leyendo el fichero completo (77 líneas): **ninguna aserción existente depende de la altura 140, de `resizeMode="contain"`, del `backgroundColor` del contenedor ni del orden antiguo de hijos** — la premisa de RF4 ("actualizar solo las aserciones que dependan de valores que desaparecen") se cumple con conjunto vacío. Los 6 `it` actuales sobreviven tal cual:

1. `does not render any hardcoded color from the old scaffold palette` — sigue verde (los estilos nuevos no introducen `#fff`/`#e0e4ea`/`#1a1a1a`/`#666`).
2. `still shows the vehicle and platform as their own text nodes` — testIDs/textos intactos.
3. `mounts the wireframe image in place of the old 3D viewer` — `vehicle-wireframe-container`/`-image` se preservan.
4. `no longer renders the old "Estado: <status>" text` — intacto.
5. `it.each` badge label — intacto.
6. `it.each` badge dot color — intacto.

Único retoque no-aserción permitido a Tests: añadir al docstring de cabecera del fichero una línea mencionando SPEC 0031 (paridad hero + capa de fondo).

### 5.3 Tests NUEVOS a AÑADIR

Imports adicionales necesarios en el fichero de test: `import { StyleSheet } from 'react-native';` (solo lo usa el test 6). El resto usa el matcher `toHaveStyle` de `@testing-library/react-native/extend-expect` (ya importado), que aplana arrays de estilo por sí solo.

Bloque nuevo al final del fichero:

```tsx
describe('VehicleInfoCard (SPEC 0031 — hero wireframe parity)', () => {
```

Con exactamente estos 9 tests (nombre de `it` y aserciones normativas):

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
   (aquí NO sirve `toHaveStyle` — asertar ausencia requiere aplanar con `StyleSheet.flatten`)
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
   (20 = `spacing.xl`; se asertan literales para no acoplar el test a los tokens)

Cada test renderiza con `connectionStatus="disconnected"` salvo que se indique otra cosa (el estado es irrelevante para estos 9 — cualquier valor fijo vale, se normaliza a `"disconnected"`).

Resultado esperado del fichero: 15 bloques `it` (6 preservados + 9 nuevos), 19 ejecuciones contando los dos `it.each` de 3 estados.

---

## 6. Impacto en tests preexistentes de OTROS ficheros

**Ninguno se rompe.** Evidencia de grep (2026-07-22, sobre todo `packages/mobile/src`):

- Grep `VehicleInfoCard` → únicos consumidores fuera del propio componente/test:
  - `src/screens/HomeScreen.tsx:5,61` — import + render con props. La interfaz de props NO cambia → sin impacto.
  - `src/theme/tokens.test.ts:7` — solo una mención en comentario, sin aserción.
  - `src/screens/HomeScreen.test.tsx:50` — mención en comentario; su única aserción relacionada es la de ausencia de colores del scaffold viejo (`#2f6fed`, `#1a1a1a`, `#e0e4ea`) sobre el árbol completo, y este contrato no introduce ninguno de esos valores. Leído el fichero completo (237 líneas): ninguna aserción toca la estructura interna del hero.
- Grep `vehicle-wireframe|vehicle-link-badge|vehicle-name|vehicle-platform|vehicle-info-card` → cero usos fuera de `VehicleInfoCard.tsx`/`VehicleInfoCard.test.tsx`. (Esto verifica también la premisa de CA4 de la SPEC.)
- Grep `toMatchSnapshot|app\.json|orientation` en `src/**/*.{ts,tsx}` → **cero resultados**: no hay snapshots que se invaliden ni ningún test que lea `app.json` (el cambio de orientación no tiene test unitario posible ni necesario; se verifica en el manifest, ver §8).

---

## 7. Riesgos y mitigaciones (prescritas de entrada)

1. **Aserciones sobre arrays de estilo RN**: `props.style` puede ser un array. Mitigación ya integrada en §5.3: usar `toHaveStyle` (aplana solo) para presencia y `StyleSheet.flatten` para asertar **ausencia** (test 6). No comparar `props.style` por igualdad directa.
2. **`pointerEvents` prop vs. style**: en RN 0.72 ambas variantes existen; el contrato fija la **prop** (canónica, y lo que lee el test 5 vía `props.pointerEvents`). Si Dev lo pusiera en el style, el test 5 fallaría — no es ambigüedad, es la forma normativa.
3. **Colapso de altura al sacar la imagen del flujo**: mitigado por diseño con `minHeight: 260` + `justifyContent: 'flex-end'` en la card (§4) — sin esto el hero se encoge ~140px y CA3 fallaría visualmente aunque los estilos de la silueta fueran correctos.
4. **Recorte del transform escalado en Android** (`overflow: 'hidden'` + `borderRadius` sobre hijos transformados tiene quirks históricos en Android): el recorte se hace en la **card** (un solo nivel de clipping, mismo patrón que la web con `.hero-widget`). No verificable headless — queda cubierto por la verificación manual CA3 del usuario; si en dispositivo la esquina redondeada no recorta la silueta, el fallback barato es re-añadir `overflow:'hidden'` + `borderRadius: radii.md` al `wireframeContainer` (decisión post-CA3, no de este ciclo).
5. **Fidelidad de encuadre (object-position/transform-origin)**: sin equivalente RN 0.72 — ya aceptado por la SPEC (RF3, nota). No intentar compensarlo en este ciclo; anotado para reevaluación tras CA3.
6. **Rotación**: cero código — `Dimensions.get()` hardcodeado no existe en `packages/mobile/src` (verificado por la SPEC §Problema). No se añade ningún listener de orientación ni layout condicional. CA2 es manual del usuario.

---

## 8. Pasos del ORQUESTADOR (no de Tests ni de Dev)

1. Verificación de suite: `cd packages/mobile && ../../node_modules/.bin/jest.cmd --silent` (todos los tests, 353 previos + 9 nuevos = 362 esperados).
2. `expo prebuild --platform android --clean` en `packages/mobile` (RF2) y verificación con grep de que `android/app/src/main/AndroidManifest.xml` ya **no** contiene `android:screenOrientation="portrait"` en la activity `.MainActivity` y **sí** conserva `orientation|screenSize` dentro de `android:configChanges` (CA1).
3. `gradlew assembleRelease` → APK instalable (CA5, mismo criterio que SPEC 0030 CA4).
4. CA2 y CA3 quedan como **verificación manual del usuario** en dispositivo — la SPEC ya las marca así; Docs NO las cierra `[x]` sin esa evidencia (regla CLAUDE.md).
5. RF5 (nota en `docs/index.html` sobre la reversión del NFR portrait-only de SPEC 0025) es del Agente Docs, como fila/nota delta — no sección+nav nueva.
