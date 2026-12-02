/**
 * UI paso 8 — escalas de grafica: pasos y marcas redondas (1, 2, 5 x 10^n), dominio que se
 * ajusta al dato con margen y con histeresis (no salta en cada lectura). Pura, sin React.
 */
export interface Domain {
  min: number;
  max: number;
}

export interface Extent {
  min: number;
  max: number;
}

/** Paso redondo m*10^n (m en 1, 2, 5, 10) mayor o igual que `raw`. Entrada no valida -> 1. */
export function niceStep(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const exp = Math.floor(Math.log10(raw));
  const base = 10 ** exp;
  const f = raw / base;
  const m = f <= 1 + 1e-9 ? 1 : f <= 2 + 1e-9 ? 2 : f <= 5 + 1e-9 ? 5 : 10;
  return clean(m * base, exp < 0 ? -exp : 0);
}

function decimalsFor(step: number): number {
  return step >= 1 ? 0 : Math.max(0, Math.ceil(-Math.log10(step) - 1e-9));
}

function clean(v: number, decimals: number): number {
  const out = Number(v.toFixed(Math.min(20, decimals)));
  return Object.is(out, -0) ? 0 : out;
}

/** Paso redondo inmediatamente menor en la serie 1/2/5 x 10^n (5 -> 2, 2 -> 1, 1 -> 0,5). */
function smallerNiceStep(step: number): number {
  const k = Math.floor(Math.log10(step) + 1e-9);
  const m = Math.round(step / 10 ** k);
  return m >= 5 ? 2 * 10 ** k : m >= 2 ? 10 ** k : 5 * 10 ** (k - 1);
}

function ticksWithStep(min: number, max: number, step: number): number[] {
  const dec = decimalsFor(step);
  const out: number[] = [];
  for (let v = Math.ceil(min / step - 1e-9) * step; v <= max + step * 1e-9; v += step) {
    out.push(clean(v, dec));
    if (out.length > 50) break;
  }
  return out;
}

/** Minimo de marcas legibles en un eje (UI paso 8 restos: con 120 px y 50..100 salian solo 2). */
export const MIN_TICKS = 3;

/**
 * Marcas redondas dentro de [min, max] (unas `count`, nunca menos de MIN_TICKS: si el paso redondo
 * deja menos, se baja al siguiente paso 1/2/5). Dominio no valido -> [].
 */
export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return [];
  let step = niceStep((max - min) / Math.max(1, count - 1));
  let out = ticksWithStep(min, max, step);
  for (let i = 0; out.length < MIN_TICKS && i < 6; i++) {
    step = smallerNiceStep(step);
    out = ticksWithStep(min, max, step);
  }
  return out;
}

/** Min y max de los valores finitos; ninguno -> null. */
export function finiteExtent(values: readonly number[]): Extent | null {
  let min = Infinity;
  let max = -Infinity;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return min === Infinity ? null : { min, max };
}

export interface DomainOptions {
  /** Limites fisicos del sensor (p. ej. 0..100 %): el dominio no los rebasa. */
  hardMin?: number | null;
  hardMax?: number | null;
  /** Margen relativo a cada lado (por defecto 8 % del rango del dato). */
  padding?: number;
  /** Numero aproximado de marcas. */
  ticks?: number;
}

/** Dominio objetivo: dato + margen, con bordes en multiplos del paso redondo. */
function targetDomain(e: Extent, o: DomainOptions): Domain {
  const span = e.max - e.min;
  const pad = span > 0 ? span * (o.padding ?? 0.08) : Math.abs(e.max) * 0.05 || 1;
  // Dato no negativo (velocidad, rpm, %): el eje no baja de 0.
  const lo0 = e.min >= 0 ? Math.max(0, e.min - pad) : e.min - pad;
  const hi0 = e.max + pad;
  const count = o.ticks ?? 5;
  let step = niceStep((hi0 - lo0) / (count - 1));
  let lo = lo0;
  let hi = hi0;
  for (let i = 0; i < 4; i++) {
    lo = Math.floor(lo0 / step + 1e-9) * step;
    hi = Math.ceil(hi0 / step - 1e-9) * step;
    const again = niceStep((hi - lo) / (count - 1));
    if (again === step) break;
    step = again;
  }
  const dec = decimalsFor(step);
  lo = clean(lo, dec);
  hi = clean(hi, dec);
  if (o.hardMin != null && Number.isFinite(o.hardMin) && lo < o.hardMin) lo = o.hardMin;
  if (o.hardMax != null && Number.isFinite(o.hardMax) && hi > o.hardMax) hi = o.hardMax;
  if (!(hi > lo)) return { min: lo0, max: hi0 };
  return { min: lo, max: hi };
}

/**
 * Siguiente dominio del eje Y con histeresis: se mantiene el previo mientras el dato quepa y
 * siga ocupando al menos la mitad del rango; se expande en cuanto el dato se sale y encoge
 * cuando el dato se queda pequeno. Devuelve el MISMO objeto si no cambia (memoizacion).
 */
export function nextDomain(prev: Domain | null, extent: Extent | null, opts: DomainOptions = {}): Domain | null {
  if (!extent) return prev;
  const target = targetDomain(extent, opts);
  if (!prev) return target;
  const inside = extent.min >= prev.min && extent.max <= prev.max;
  const tooBig = target.max - target.min < (prev.max - prev.min) * 0.5;
  if (inside && !tooBig) return prev;
  return target;
}

/** Texto de una marca: decimales segun el paso; `compact` usa "k" para miles exactos. */
export function formatTick(v: number, step: number, opts: { compact?: boolean } = {}): string {
  if (opts.compact && v !== 0 && step >= 1000 && Math.abs(v) % 1000 === 0) return `${v / 1000}k`;
  const s = v.toFixed(decimalsFor(step));
  return s === '-0' ? '0' : s.replace(/^-0(\.0+)?$/, '0');
}

/** Hora relativa compacta para el eje X y el tooltip: "m:ss" (o "s s" bajo un minuto). */
export function formatClock(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0 s';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Valor legible: decimales segun el tamano del rango (sin ceros sobrantes). */
export function formatValue(v: number, span: number): string {
  if (!Number.isFinite(v)) return '—';
  const dec = !Number.isFinite(span) || span <= 0 ? 2 : span >= 100 ? 0 : span >= 10 ? 1 : 2;
  return String(Number(v.toFixed(dec)));
}
