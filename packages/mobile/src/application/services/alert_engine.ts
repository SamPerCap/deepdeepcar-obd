import { VOLTAGE_PROFILES, type VoltageProfile } from '@/core/constants/voltage_profiles';

/**
 * SPEC 0050 — motor de alertas en vivo (puro). Cada regla tiene condición de
 * disparo, tiempo mínimo sostenido (anti-rebote), condición de rearme
 * (histéresis) y enfriamiento entre avisos. No conoce notificaciones ni BLE.
 */

export interface AlertInput {
  readonly coolantC: number | null;
  readonly voltage: number | null;
  readonly rpm: number | null;
}

export type AlertLevel = 'critical' | 'warning' | 'info';
export type AlertId = 'overheat' | 'lowVoltage' | 'highVoltage' | 'coldHighRpm';

export interface FiredAlert {
  readonly id: AlertId;
  readonly level: AlertLevel;
  readonly title: string;
  readonly body: string;
  readonly measured: number;
  readonly threshold: number;
}

interface AlertRule {
  readonly id: AlertId;
  readonly level: AlertLevel;
  readonly holdMs: number;
  readonly threshold: number;
  /** Valor medido si la condición se cumple, null si no (o falta el dato). */
  readonly active: (i: AlertInput) => number | null;
  /** true cuando el valor ha vuelto a la zona segura (histéresis) y la alerta puede rearmarse. */
  readonly cleared: (i: AlertInput) => boolean;
  readonly message: (v: number) => { title: string; body: string };
}

const CONVENTIONAL = VOLTAGE_PROFILES.conventional;

/** Umbrales fijos; los de tensión son los del perfil convencional (las reglas los toman del perfil, P1-5). */
export const ALERT_THRESHOLDS = {
  overheatC: 108, // = dangerHigh del PID 05 en el catálogo (test de coherencia en alert_engine.test.ts)
  overheatClearC: 105, // = warnHigh del PID 05
  lowVoltage: CONVENTIONAL.lowVoltage,
  lowVoltageClear: CONVENTIONAL.lowVoltageClear,
  highVoltage: CONVENTIONAL.highVoltage,
  highVoltageClear: CONVENTIONAL.highVoltageClear,
  runningRpm: 500,
  coldC: 50,
  coldRpm: 3500,
  cooldownMs: 5 * 60_000
} as const;

const A = ALERT_THRESHOLDS;
const running = (i: AlertInput): boolean => (i.rpm ?? 0) >= A.runningRpm;

/** P1-5: reglas con los umbrales de tensión del perfil elegido. */
export function buildAlertRules(p: VoltageProfile): readonly AlertRule[] {
  return [
  {
    id: 'overheat',
    level: 'critical',
    holdMs: 5_000,
    threshold: A.overheatC,
    active: (i) => (i.coolantC !== null && i.coolantC >= A.overheatC ? i.coolantC : null),
    cleared: (i) => i.coolantC !== null && i.coolantC < A.overheatClearC,
    message: (v) => ({ title: 'Motor sobrecalentado', body: `Refrigerante a ${v} °C. Detente en un lugar seguro y apaga el motor.` })
  },
  {
    id: 'lowVoltage',
    level: 'warning',
    holdMs: p.lowVoltageHoldMs,
    threshold: p.lowVoltage,
    active: (i) => (running(i) && i.voltage !== null && i.voltage < p.lowVoltage ? i.voltage : null),
    cleared: (i) => i.voltage !== null && i.voltage >= p.lowVoltageClear,
    message: (v) => ({ title: 'El alternador no carga', body: `${v} V con el motor en marcha: la batería se está descargando.` })
  },
  {
    id: 'highVoltage',
    level: 'warning',
    holdMs: 10_000,
    threshold: p.highVoltage,
    active: (i) => (i.voltage !== null && i.voltage > p.highVoltage ? i.voltage : null),
    cleared: (i) => i.voltage !== null && i.voltage <= p.highVoltageClear,
    message: (v) => ({ title: 'Tensión demasiado alta', body: `${v} V: posible fallo del regulador del alternador.` })
  },
  {
    id: 'coldHighRpm',
    level: 'info',
    holdMs: 2_000,
    threshold: A.coldRpm,
    active: (i) => (i.coolantC !== null && i.coolantC < A.coldC && (i.rpm ?? 0) > A.coldRpm ? (i.rpm as number) : null),
    cleared: (i) => (i.rpm ?? 0) <= A.coldRpm || (i.coolantC ?? 0) >= A.coldC,
    message: (v) => ({ title: 'Motor frío', body: `${Math.round(v)} rpm con el motor por debajo de ${A.coldC} °C: evita revolucionarlo hasta que se caliente.` })
  }
  ];
}

/** Reglas con el perfil convencional (compatibilidad SPEC 0050 y tests). */
export const ALERT_RULES: readonly AlertRule[] = buildAlertRules(CONVENTIONAL);

interface RuleState {
  since: number | null; // desde cuándo se cumple la condición
  armed: boolean; // false tras disparar, hasta que se limpie
  lastFired: number;
}

export class AlertEngine {
  private readonly state = new Map<AlertId, RuleState>();

  constructor(private readonly rules: readonly AlertRule[] = ALERT_RULES) {
    for (const r of rules) this.state.set(r.id, { since: null, armed: true, lastFired: -Infinity });
  }

  evaluate(input: AlertInput, now: number): FiredAlert[] {
    const fired: FiredAlert[] = [];
    for (const rule of this.rules) {
      const st = this.state.get(rule.id) as RuleState;
      if (!st.armed && rule.cleared(input)) st.armed = true;
      const value = rule.active(input);
      if (value === null) {
        st.since = null;
        continue;
      }
      st.since ??= now;
      if (st.armed && now - st.since >= rule.holdMs && now - st.lastFired >= A.cooldownMs) {
        st.armed = false;
        st.lastFired = now;
        fired.push({ id: rule.id, level: rule.level, measured: value, threshold: rule.threshold, ...rule.message(value) });
      }
    }
    return fired;
  }
}
