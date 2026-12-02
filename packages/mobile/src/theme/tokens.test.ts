/**
 * SPEC 0025 — theme tokens (RF1, CA1 anchor).
 *
 * UI paso 6 (2026-11-30): fondos grafito; ver el bloque de contraste WCAG al final.
 * Verifies the exact oklch->sRGB conversion table persisted in the
 * Architect's contract (specs/active/0025_contract.md §1/§2) value-by-value,
 * so Dev's `tokens.ts` can't silently drift from the documented palette that
 * `AppHeader`/`HealthCard`/`VehicleInfoCard`/`HomeScreen` all key off.
 */
import { colors, spacing, radii, fonts, typography, touch } from './tokens';

describe('theme tokens (SPEC 0025 §1/§2)', () => {
  describe('colors — exact oklch->hex table', () => {
    it('matches the exact solid hex values', () => {
      expect(colors.bg).toBe('#101419');
      expect(colors.bgWash).toBe('#0e171d');
      expect(colors.surface).toBe('#1f2631');
      expect(colors.surface2).toBe('#2e3846');
      expect(colors.fg).toBe('#e3e8ef');
      expect(colors.muted).toBe('#a3acb8');
      expect(colors.accent).toBe('#00d6d7');
      expect(colors.data2).toBe('#f0b135');
      expect(colors.success).toBe('#51c672');
      expect(colors.warn).toBe('#f0b135');
      expect(colors.danger).toBe('#f14445');
    });

    it('matches the exact alpha (rgba) token values', () => {
      expect(colors.border).toBe('rgba(255,255,255,0.16)'); // P1-13
      expect(colors.borderStrong).toBe('rgba(255,255,255,0.26)');
      expect(colors.accentDim).toBe('rgba(0,214,215,0.14)');
      expect(colors.accentLine).toBe('rgba(0,214,215,0.55)');
      expect(colors.successDim).toBe('rgba(81,198,114,0.14)');
      expect(colors.warnDim).toBe('rgba(240,177,53,0.14)');
      expect(colors.dangerDim).toBe('rgba(241,68,69,0.14)');
      expect(colors.overlay).toBe('rgba(0,0,0,0.7)');
    });

    it('exposes exactly the documented color keys (catches accidental drift/renames)', () => {
      expect(Object.keys(colors).sort()).toEqual(
        [
          'bg',
          'bgWash',
          'surface',
          'surface2',
          'fg',
          'muted',
          'border',
          'borderStrong',
          'accent',
          'accentDim',
          'accentLine',
          'data2',
          'success',
          'successDim',
          'warn',
          'warnDim',
          'danger',
          'dangerDim',
          'overlay'
        ].sort()
      );
    });
  });

  describe('spacing scale (px)', () => {
    it('matches the exact contract values', () => {
      // UI paso 7: escala 4/8/12/16/24/32/48; `section` (aire entre secciones) es la de 32.
      expect(spacing).toEqual({ xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, section: 32, xxxl: 48 });
    });

    it('UI paso 7: entre secciones hay más aire que dentro de una tarjeta', () => {
      expect(spacing.section).toBeGreaterThanOrEqual(2 * spacing.lg);
    });
  });

  describe('jerarquía tipográfica (UI paso 7)', () => {
    it('pantalla > sección > tarjeta > cuerpo > secundario, con saltos claros', () => {
      const levels = [typography.screenTitle, typography.sectionTitle, typography.cardTitle, typography.body, typography.caption];
      for (let i = 1; i < levels.length; i++) expect(levels[i - 1]).toBeGreaterThan(levels[i]);
      // Entre los títulos, al menos un 20 % de salto (no 13/14/15).
      expect(typography.screenTitle / typography.sectionTitle).toBeGreaterThanOrEqual(1.2);
      expect(typography.sectionTitle / typography.cardTitle).toBeGreaterThanOrEqual(1.2);
      expect(typography.screenTitle).toBeGreaterThanOrEqual(28);
      expect(typography.screenTitle).toBeLessThanOrEqual(32);
    });
  });

  describe('radii scale', () => {
    it('matches the exact contract values', () => {
      expect(radii).toEqual({ sm: 9, md: 14, pill: 999 });
    });
  });

  describe('font family names', () => {
    it('match the exact @expo-google-fonts export names used by App.tsx useFonts()', () => {
      expect(fonts).toEqual({
        display: 'Orbitron_700Bold',
        displayBold: 'Orbitron_800ExtraBold',
        mono: 'JetBrainsMono_500Medium',
        monoRegular: 'JetBrainsMono_400Regular',
        body: 'System'
      });
    });
  });

  describe('legibilidad en el coche (auditoría P1-13/P1-15)', () => {
    it('cuerpo >= 16 px, valores en vivo 32-48 y toque >= 48 dp', () => {
      expect(typography.body).toBeGreaterThanOrEqual(16);
      expect(typography.caption).toBeGreaterThanOrEqual(14);
      expect(typography.value).toBeGreaterThanOrEqual(32);
      expect(typography.valueLarge).toBeLessThanOrEqual(48);
      expect(touch.minTarget).toBeGreaterThanOrEqual(48);
    });
  });
});
/** Luminancia relativa WCAG 2.x de un color `#rrggbb`. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const SURFACES = { bg: colors.bg, surface: colors.surface, surface2: colors.surface2 };

describe('tokens: contraste WCAG', () => {
  it('calcula el ratio de referencia (blanco/negro = 21:1)', () => {
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 5);
  });

  for (const [name, bg] of Object.entries(SURFACES)) {
    it(`fg y muted sobre ${name} >= 4,5:1`, () => {
      expect(contrast(colors.fg, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colors.muted, bg)).toBeGreaterThanOrEqual(4.5);
    });
    it(`estados y acento sobre ${name} >= 3:1`, () => {
      for (const c of [colors.success, colors.warn, colors.danger, colors.accent]) {
        expect(contrast(c, bg)).toBeGreaterThanOrEqual(3);
      }
    });
  }

  it('superficies separadas entre si >= 1,2:1', () => {
    expect(contrast(colors.surface, colors.bg)).toBeGreaterThanOrEqual(1.2);
    expect(contrast(colors.surface2, colors.surface)).toBeGreaterThanOrEqual(1.2);
  });

  it('bg es grafito, no negro absoluto', () => {
    expect(luminance(colors.bg)).toBeGreaterThan(0.005);
  });
});
