/**
 * Revlink palette (SPEC 0025 §1). UI step 6: backgrounds raised to graphite so that
 * bg / surface / surface2 separate (>= 1.2:1 between them) and `muted` lightened
 * to keep >= 4.5:1 on all surfaces. Guaranteed by
 * `tokens.test.ts`. Accent and state colours unchanged.
 */
export const colors = {
  bg: '#101419',
  bgWash: '#0e171d',
  surface: '#1f2631',
  surface2: '#2e3846',
  fg: '#e3e8ef',
  muted: '#a3acb8',
  // Audit P1-13: borders more visible in sunlight (previously 0.08 / 0.14).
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
  /** Scrim of modals and bottom sheets. */
  overlay: 'rgba(0,0,0,0.7)',
} as const;

/**
 * Spacing scale (px), UI step 7: 4/8/12/16/24/32/48. Inside a card
 * up to `lg` is used; between cards of the same section `lg`; between sections
 * `section` (32) and after the screen header `xxl`. This way the eye separates blocks
 * by air, without reading.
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

/** Border radii. `md`/`sm` carry --radius/--radius-sm; `pill` for pills. */
export const radii = {
  sm: 9,
  md: 14,
  pill: 999,
} as const;

/** Typographic family names (match the exports of @expo-google-fonts). */
export const fonts = {
  display: 'Orbitron_700Bold',
  displayBold: 'Orbitron_800ExtraBold',
  mono: 'JetBrainsMono_500Medium',
  monoRegular: 'JetBrainsMono_400Regular',
  body: 'System',
} as const;

/**
 * Audit P1-13 — typographic scale legible in the car (px). What is read
 * while driving or at a glance does not go below `body`; live values, 32-48.
 */
export const typography = {
  caption: 14,
  body: 16,
  bodyLarge: 18,
  title: 20,
  /** Highlighted value inside a narrow card (vehicle, health, detail). */
  valueCompact: 24,
  value: 32,
  valueLarge: 48,
  /**
   * UI step 7 — heading hierarchy with clear jumps (>= 1.2x between levels):
   * screen 30 > section 22 > card 18 (bold) > body 16 > secondary 14.
   */
  screenTitle: 30,
  sectionTitle: 22,
  cardTitle: 18,
} as const;

/** Typographic weights of the hierarchy (UI step 7). */
export const weights = {
  screenTitle: '800',
  sectionTitle: '700',
  cardTitle: '700',
} as const;

/** Icon sizes (dp): screen header, section and tab. */
export const iconSize = {
  screen: 30,
  section: 22,
  tab: 26,
} as const;

/** Audit P1-15 — minimum touch area (dp, Material guideline). */
export const touch = {
  minTarget: 48,
} as const;

export type Colors = typeof colors;
export type ColorToken = keyof Colors;
export type Spacing = typeof spacing;
export type Radii = typeof radii;
export type Fonts = typeof fonts;
