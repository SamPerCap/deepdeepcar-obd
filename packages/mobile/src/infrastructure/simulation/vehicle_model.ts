/**
 * Simulador de ECU — modelo de vehículo (puro, determinista).
 * Gasolina 1.0 TSI tipo EA211 (speed-density, sin MAF). El estado depende solo
 * del tiempo transcurrido y del escenario: así una prueba es reproducible.
 * Valores físicos plausibles, NO calibrados contra un coche real.
 */

export type ScenarioId = 'healthy' | 'vacuum_leak' | 'weak_battery' | 'overheating' | 'cleared_dtcs' | 'mil_on' | 'multi_ecu' | 'ignition_off';

export interface Scenario {
  readonly id: ScenarioId;
  readonly label: string;
  /** Qué debería detectar la app con este escenario (para probar a mano). */
  readonly expect: string;
  readonly ltftPct: number;
  readonly stftBiasPct: number;
  readonly restingVoltage: number;
  readonly chargingVoltage: number;
  readonly crankDipVoltage: number;
  readonly coolantTargetC: number;
  readonly storedDtcs: readonly string[];
  readonly pendingDtcs: readonly string[];
  readonly milOn: boolean;
  readonly monitorsIncomplete: boolean;
  readonly kmSinceClear: number;
  readonly warmUpsSinceClear: number;
  readonly minutesSinceClear: number;
  readonly kmWithMil: number;
  readonly minutesWithMil: number;
  /** P1-1: hay una segunda ECU (cambio, 7E9) que responde a las peticiones en broadcast (7DF). */
  readonly tcm: boolean;
  /** DTC confirmados de la ECU del cambio (solo si `tcm`). */
  readonly tcmStoredDtcs: readonly string[];
  /** UI paso 5a: contacto quitado. El adaptador contesta a los AT, la ECU no responde a nada (UNABLE TO CONNECT). */
  readonly ecuOff: boolean;
}

const BASE: Omit<Scenario, 'id' | 'label' | 'expect'> = {
  ltftPct: 1.6,
  stftBiasPct: 0,
  restingVoltage: 12.6,
  chargingVoltage: 14.2,
  crankDipVoltage: 10.4,
  coolantTargetC: 90,
  storedDtcs: [],
  pendingDtcs: [],
  milOn: false,
  monitorsIncomplete: false,
  kmSinceClear: 18450,
  warmUpsSinceClear: 255,
  minutesSinceClear: 65535,
  kmWithMil: 0,
  minutesWithMil: 0,
  tcm: false,
  tcmStoredDtcs: [],
  ecuOff: false
};

export const SCENARIOS: Readonly<Record<ScenarioId, Scenario>> = {
  healthy: { ...BASE, id: 'healthy', label: 'Coche sano', expect: 'Todo en verde, sin averías.' },
  vacuum_leak: {
    ...BASE,
    id: 'vacuum_leak',
    label: 'Toma de aire',
    expect: 'Fuel trims altos (LTFT ~+14 %), P0171 pendiente; salud en ámbar/rojo en mezcla.',
    ltftPct: 14,
    stftBiasPct: 6,
    pendingDtcs: ['P0171']
  },
  weak_battery: {
    ...BASE,
    id: 'weak_battery',
    label: 'Batería débil',
    expect: 'Tensión en reposo baja (~11,9 V) y caída fuerte al arrancar; alerta de tensión.',
    restingVoltage: 11.9,
    crankDipVoltage: 8.9,
    chargingVoltage: 13.4
  },
  overheating: {
    ...BASE,
    id: 'overheating',
    label: 'Sobretemperatura',
    expect: 'El refrigerante sube hasta ~112 °C; alerta de sobretemperatura.',
    coolantTargetC: 112
  },
  cleared_dtcs: {
    ...BASE,
    id: 'cleared_dtcs',
    label: 'Códigos borrados hace poco',
    expect: 'Segunda mano en rojo: monitores incompletos, 12 km y 2 arranques desde el borrado.',
    monitorsIncomplete: true,
    kmSinceClear: 12,
    warmUpsSinceClear: 2,
    minutesSinceClear: 25
  },
  mil_on: {
    ...BASE,
    id: 'mil_on',
    label: 'Testigo encendido',
    expect: 'P0301 confirmada con freeze frame, P0420 pendiente, MIL encendido, 340 km con testigo.',
    milOn: true,
    storedDtcs: ['P0301'],
    pendingDtcs: ['P0420'],
    kmWithMil: 340,
    minutesWithMil: 410
  },
  multi_ecu: {
    ...BASE,
    id: 'multi_ecu',
    label: 'Motor + cambio',
    expect: 'Dos centralitas responden (7E8 motor, 7E9 cambio); P0715 del cambio aparece en averías aunque el motor esté limpio.',
    tcm: true,
    tcmStoredDtcs: ['P0715']
  },
  ignition_off: {
    ...BASE,
    id: 'ignition_off',
    label: 'Contacto quitado',
    expect: 'El adaptador conecta pero la centralita no responde: la conexión falla en «ECU detectada» con la causa y Reintentar.',
    ecuOff: true
  }
};

export interface VehicleState {
  readonly engineRunning: boolean;
  readonly rpm: number;
  readonly speedKmh: number;
  readonly throttlePct: number;
  readonly mapKPa: number;
  readonly loadPct: number;
  readonly coolantC: number;
  readonly intakeC: number;
  readonly oilC: number;
  readonly ambientC: number;
  readonly baroKPa: number;
  readonly voltage: number;
  readonly stftPct: number;
  readonly ltftPct: number;
  readonly fuelLevelPct: number;
  readonly runTimeS: number;
  /** P1-6: PID 03 byte A (1 lazo abierto en frío, 2 lazo cerrado, 4 lazo abierto por carga o corte en deceleración). */
  readonly fuelSystemStatus: number;
  /** P1-6: corte de inyección en deceleración (retención): la ECU no inyecta. */
  readonly fuelCut: boolean;
  /** P1-6: lambda comandada (PID 44). < 1 enriquecida a plena carga; en corte la ECU informa el máximo. */
  readonly commandedLambda: number;
}

/** Contacto puesto sin arrancar durante los primeros segundos, para probar la tensión en reposo y la caída al arrancar. */
export const CRANK_START_S = 4;
export const CRANK_END_S = 5;
/**
 * Tras arrancar, el coche se queda parado al ralentí este tiempo antes de empezar a conducir:
 * así hay margen para leer averías y hacer el chequeo (bloqueados en marcha) antes del modo conducción.
 */
export const PARKED_IDLE_S = 180;
/** Ciclo de conducción en bucle: [segundo, rpm, km/h, MAP kPa]. Picos de MAP > 100 kPa = soplado del turbo. */
const CYCLE: ReadonlyArray<readonly [number, number, number, number]> = [
  [0, 800, 0, 32],
  [30, 800, 0, 32],
  [40, 2600, 30, 115],
  [50, 2000, 50, 55],
  [120, 2000, 50, 50],
  [135, 3100, 90, 140],
  [145, 2300, 90, 62],
  [220, 2300, 90, 60],
  [250, 1000, 20, 28],
  [260, 800, 0, 32],
  [300, 800, 0, 32]
];
const CYCLE_S = CYCLE[CYCLE.length - 1][0];
const AMBIENT_C = 18;

function lerp(a: number, b: number, f: number): number {
  return a + (b - a) * f;
}

function cycleAt(t: number): { rpm: number; speed: number; map: number } {
  const s = t % CYCLE_S;
  for (let i = 1; i < CYCLE.length; i++) {
    const [t1, r1, v1, m1] = CYCLE[i];
    if (s <= t1) {
      const [t0, r0, v0, m0] = CYCLE[i - 1];
      const f = t1 === t0 ? 0 : (s - t0) / (t1 - t0);
      return { rpm: lerp(r0, r1, f), speed: lerp(v0, v1, f), map: lerp(m0, m1, f) };
    }
  }
  return { rpm: 800, speed: 0, map: 32 };
}

/** P1-6: retención = mariposa casi cerrada (MAP bajo) a rpm por encima del ralentí y en movimiento. */
export const FUEL_CUT = { maxMapKPa: 35, minRpm: 1100, minSpeedKmh: 10 } as const;
/** Lambda que informa la ECU simulada en corte (máximo representable ≈ 2). */
export const FUEL_CUT_LAMBDA = 1.999;
export const FULL_LOAD_LAMBDA = 0.88;

/** Ruido pequeño y determinista (no Math.random): mismas lecturas para el mismo t. */
function jitter(t: number, amp: number, phase: number): number {
  return amp * Math.sin(t * 1.7 + phase) * Math.cos(t * 0.31 + phase * 2);
}

export function vehicleStateAt(elapsedMs: number, sc: Scenario): VehicleState {
  const t = Math.max(0, elapsedMs / 1000);
  const engineRunning = t >= CRANK_END_S;
  const runT = engineRunning ? t - CRANK_END_S : 0;
  const c = engineRunning ? (runT < PARKED_IDLE_S ? { rpm: 800, speed: 0, map: 32 } : cycleAt(runT - PARKED_IDLE_S)) : { rpm: t >= CRANK_START_S ? 220 : 0, speed: 0, map: 101 };
  const rpm = Math.max(0, c.rpm + (engineRunning ? jitter(t, 25, 1) : 0));
  const mapKPa = Math.max(20, c.map + (engineRunning ? jitter(t, 1.5, 2) : 0));
  // Calentamiento exponencial (~4 min a temperatura de trabajo); el escenario fija el objetivo.
  const coolantC = AMBIENT_C + (sc.coolantTargetC - AMBIENT_C) * (1 - Math.exp(-runT / 80));
  let voltage = sc.restingVoltage;
  if (t >= CRANK_START_S && t < CRANK_END_S) voltage = sc.crankDipVoltage;
  else if (engineRunning) voltage = sc.chargingVoltage + jitter(t, 0.05, 3);
  const speedKmh = Math.max(0, c.speed);
  const fuelCut = engineRunning && mapKPa < FUEL_CUT.maxMapKPa && rpm > FUEL_CUT.minRpm && speedKmh > FUEL_CUT.minSpeedKmh;
  const fullLoad = engineRunning && mapKPa > 100;
  const fuelSystemStatus = !engineRunning ? 0 : fuelCut || fullLoad ? 0x04 : coolantC < 40 ? 0x01 : 0x02;
  const commandedLambda = fuelCut ? FUEL_CUT_LAMBDA : fullLoad ? FULL_LOAD_LAMBDA : 1;
  return {
    engineRunning,
    fuelSystemStatus,
    fuelCut,
    commandedLambda,
    rpm,
    speedKmh,
    throttlePct: engineRunning ? Math.min(100, Math.max(0, (mapKPa - 28) * 0.7)) : 0,
    mapKPa,
    loadPct: engineRunning ? Math.min(100, (mapKPa / 101.3) * 75) : 0,
    coolantC,
    intakeC: AMBIENT_C + 8 + (engineRunning ? (mapKPa > 100 ? 12 : 4) : 0),
    oilC: AMBIENT_C + (sc.coolantTargetC - AMBIENT_C) * (1 - Math.exp(-runT / 140)),
    ambientC: AMBIENT_C,
    baroKPa: 101,
    voltage,
    stftPct: engineRunning ? sc.stftBiasPct + jitter(t, 3, 4) : 0,
    ltftPct: sc.ltftPct,
    fuelLevelPct: Math.max(5, 62 - runT / 600),
    runTimeS: Math.floor(runT)
  };
}
