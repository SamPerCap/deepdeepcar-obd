/**
 * Paleta Revlink (SPEC 0025 §1). UI paso 6: fondos subidos a grafito para que
 * bg / surface / surface2 se separen (>= 1,2:1 entre si) y `muted` aclarado
 * para mantener >= 4,5:1 sobre todas las superficies. Lo garantiza
 * `tokens.test.ts`. Acento y colores de estado sin cambios.
 */
export const colors = {
  bg: '#101419',
  bgWash: '#0e171d',
  surface: '#1f2631',
  surface2: '#2e3846',
  fg: '#e3e8ef',
  muted: '#a3acb8',
  // Auditoría P1-13: bordes más visibles al sol (antes 0.08 / 0.14).
  border: 'rgba(255,255,255,0.16)',
  borderStrong: 'rgba(255,255,255,0.26)',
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
  /** Velo de los modales y hojas inferiores. */
  overlay: 'rgba(0,0,0,0.7)',
} as const;

/**
 * Escala de espaciado (px), UI paso 7: 4/8/12/16/24/32/48. Dentro de una tarjeta
 * se usa hasta `lg`; entre tarjetas de una misma sección `lg`; entre secciones
 * `section` (32) y tras la cabecera de pantalla `xxl`. Así el ojo separa bloques
 * por el aire, sin leer.
 */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
  section: 32,
  xxxl: 48,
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

/**
 * Auditoría P1-13 — escala tipográfica legible en el coche (px). Lo que se lee
 * conduciendo o de un vistazo no baja de `body`; los valores en vivo, 32-48.
 */
export const typography = {
  caption: 14,
  body: 16,
  bodyLarge: 18,
  title: 20,
  /** Valor destacado dentro de una tarjeta estrecha (vehículo, salud, detalle). */
  valueCompact: 24,
  value: 32,
  valueLarge: 48,
  /**
   * UI paso 7 — jerarquía de títulos con saltos claros (>= 1,2x entre niveles):
   * pantalla 30 > sección 22 > tarjeta 18 (negrita) > cuerpo 16 > secundario 14.
   */
  screenTitle: 30,
  sectionTitle: 22,
  cardTitle: 18,
} as const;

/** Pesos tipográficos de la jerarquía (UI paso 7). */
export const weights = {
  screenTitle: '800',
  sectionTitle: '700',
  cardTitle: '700',
} as const;

/** Tamaños de icono (dp): cabecera de pantalla, de sección y pestaña. */
export const iconSize = {
  screen: 30,
  section: 22,
  tab: 26,
} as const;

/** Auditoría P1-15 — área táctil mínima (dp, guía Material). */
export const touch = {
  minTarget: 48,
} as const;

export type Colors = typeof colors;
export type ColorToken = keyof Colors;
export type Spacing = typeof spacing;
export type Radii = typeof radii;
export type Fonts = typeof fonts;
