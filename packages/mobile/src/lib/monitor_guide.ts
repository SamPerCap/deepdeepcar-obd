import type { MonitorId, ReadinessStatus } from '@/core/value_objects/readiness';

/**
 * SPEC 0087 C — what each emission self-test checks and the driving that usually completes it, for a
 * petrol engine. Idea from Caruspex `drive_cycle_guide.rs`, own texts. Generic guidance: every maker sets
 * its own conditions. No text may ask for a speed over a limit, a manoeuvre against traffic, the phone in
 * hand while driving or clearing codes (guarded by the test).
 */
export interface MonitorAdvice {
  readonly checks: string;
  readonly driving: string;
  /** Only starts with an engine that has been off for hours. */
  readonly coldStart: boolean;
}

export const MONITOR_ADVICE: Readonly<Partial<Record<MonitorId, MonitorAdvice>>> = {
  misfire: {
    checks: 'Que la gasolina se queme bien en todos los cilindros.',
    driving: 'Se comprueba siempre. Suele bastar con unos minutos de conducción normal.',
    coldStart: false
  },
  fuelSystem: {
    checks: 'Que la centralita mantiene la mezcla de aire y gasolina dentro de su margen.',
    driving: 'Se comprueba siempre con el motor caliente. Suele bastar con 5-10 minutos entre ralentí y marcha constante.',
    coldStart: false
  },
  components: {
    checks: 'Que los sensores y actuadores del motor dan valores creíbles.',
    driving: 'Suele completarse solo a los pocos minutos de arrancar.',
    coldStart: false
  },
  catalyst: {
    checks: 'Que el catalizador sigue limpiando los gases, comparando las sondas de antes y después.',
    driving: 'Con el motor bien caliente, 10-15 minutos a velocidad constante por carretera, con el acelerador suave. Puede necesitar varios trayectos.',
    coldStart: false
  },
  heatedCatalyst: {
    checks: 'El calentador del catalizador, que pocos coches llevan.',
    driving: 'Arranca con el motor frío y conduce con normalidad desde el principio.',
    coldStart: true
  },
  evap: {
    checks: 'Que el depósito y sus tubos no dejan escapar vapores de gasolina.',
    driving:
      'Suele ser el más lento. Tapón bien cerrado, depósito entre un cuarto y tres cuartos, coche parado toda la noche y después un trayecto tranquilo. Algunos coches lo hacen ya aparcados; con mucho frío o calor puede no empezar.',
    coldStart: true
  },
  secondaryAir: {
    checks: 'La bomba que mete aire en el escape tras un arranque en frío.',
    driving: 'Arranca tras varias horas parado y conduce suave los primeros minutos.',
    coldStart: true
  },
  acRefrigerant: {
    checks: 'El gas del aire acondicionado; casi ningún coche lo usa.',
    driving: 'Con el motor caliente, unos minutos con el aire acondicionado puesto.',
    coldStart: false
  },
  o2Sensor: {
    checks: 'Que las sondas lambda reaccionan rápido a los cambios de la mezcla.',
    driving: 'Con el motor caliente, unos 10 minutos a velocidad constante por carretera y, donde el tráfico lo permita, algunas deceleraciones largas soltando el acelerador con una marcha puesta.',
    coldStart: false
  },
  o2Heater: {
    checks: 'El calentador de las sondas lambda.',
    driving: 'Arranca con el motor frío; suele completarse en los primeros minutos.',
    coldStart: true
  },
  egr: {
    checks: 'La recirculación de gases de escape o, en muchos motores de gasolina, la distribución variable.',
    driving: 'Con el motor caliente, marcha constante por carretera y, donde el tráfico lo permita, deceleraciones largas soltando el acelerador con una marcha puesta.',
    coldStart: false
  }
};

export interface MonitorGuideItem {
  readonly id: MonitorId;
  readonly advice: MonitorAdvice | null;
}

export interface MonitorGuide {
  readonly headline: string;
  /** Incomplete monitors, cold-start ones first (the hardest to arrange). */
  readonly items: readonly MonitorGuideItem[];
  /** Things to sort out first; empty when there is nothing. */
  readonly notes: readonly string[];
}

export function buildMonitorGuide(status: ReadinessStatus): MonitorGuide {
  const total = status.monitors.length;
  const pending = status.monitors.filter((m) => !m.complete);
  const notes: string[] = [];
  if (status.milOn || (status.dtcCount ?? 0) > 0) {
    notes.push('Hay averías registradas. Mira primero el apartado Averías: con una avería presente, algunos autodiagnósticos no llegan a completarse.');
  }
  if (total === 0) return { headline: 'El coche no informa de sus autodiagnósticos.', items: [], notes };
  if (pending.length === 0) return { headline: `Los ${total} autodiagnósticos están completados.`, items: [], notes };
  if (status.compressionIgnition) notes.push('El coche se identifica como diésel y esta guía es para gasolina: se muestra solo qué falta.');
  const items = pending
    .map((m) => ({ id: m.id, advice: status.compressionIgnition ? null : MONITOR_ADVICE[m.id] ?? null }))
    .sort((a, b) => Number(b.advice?.coldStart ?? false) - Number(a.advice?.coldStart ?? false));
  return { headline: `${pending.length === 1 ? 'Falta' : 'Faltan'} ${pending.length} de ${total} por completar.`, items, notes };
}

export const MONITOR_GUIDE_SAFETY =
  'Léelo antes de salir y deja el móvil guardado. Respeta siempre los límites y el tráfico: suele bastar con unos días de conducción variada.';

export const MONITOR_GUIDE_DISCLAIMER =
  'Orientación general para motores de gasolina: cada fabricante fija sus condiciones y pueden ser distintas en tu coche. ' +
  'Los autodiagnósticos vuelven a empezar si se borran las averías o se desconecta la batería, así que evita ambas cosas antes de la inspección. ' +
  'Que estén completados no garantiza pasar la ITV.';
