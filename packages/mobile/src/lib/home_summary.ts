/**
 * Auditoría 2026-11-29, bloque C (U1): lógica pura del resumen de Home.
 * Home solo muestra lo que se ha leído del coche; sin datos, lo dice.
 */
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import type { DtcReport } from '@/application/services/dtc_service';
import type { HealthState } from '@/components/HealthCard';
import { getDisplayMeta, readingTraffic } from '@/lib/sensor_display_catalog';
import type { Traffic } from '@/core/value_objects/traffic';

/** WMI (3 primeros caracteres del VIN) → fabricante. Lista corta de marcas habituales en España. */
const WMI_MAKES: Readonly<Record<string, string>> = {
  VSS: 'SEAT',
  VSE: 'SEAT',
  WVW: 'Volkswagen',
  WV1: 'Volkswagen Vehículos Comerciales',
  WV2: 'Volkswagen Vehículos Comerciales',
  WAU: 'Audi',
  TMB: 'Škoda',
  WBA: 'BMW',
  WDD: 'Mercedes-Benz',
  WDB: 'Mercedes-Benz',
  VF1: 'Renault',
  VF3: 'Peugeot',
  VF7: 'Citroën',
  VR3: 'Peugeot',
  UU1: 'Dacia',
  ZFA: 'Fiat',
  WF0: 'Ford',
  W0L: 'Opel',
  W0V: 'Opel',
  YV1: 'Volvo',
  SJN: 'Nissan',
  VSK: 'Nissan',
  JTD: 'Toyota',
  VNK: 'Toyota',
  KMH: 'Hyundai',
  TMA: 'Hyundai',
  KNA: 'Kia',
  U5Y: 'Kia',
  JMZ: 'Mazda',
  JHM: 'Honda',
};

/** Posición 10 del VIN: dígitos 1-9 = 2001-2009; letras (sin I, O, Q, U, Z) = 2010-2030. */
const YEAR_LETTERS = 'ABCDEFGHJKLMNPRSTVWXY';
function modelYear(code: string): number | null {
  if (/^[1-9]$/.test(code)) return 2000 + Number(code);
  const i = YEAR_LETTERS.indexOf(code);
  return i >= 0 ? 2010 + i : null;
}

export interface VehicleIdentity {
  readonly identified: boolean;
  readonly make: string | null;
  readonly title: string;
  readonly subtitle: string;
}

/** Vehículo a partir del VIN (modo 09 02). Nunca inventa un modelo. */
export function vehicleFromVin(vin: string | null): VehicleIdentity {
  if (!vin || vin.length !== 17) {
    return {
      identified: false,
      make: null,
      title: 'Vehículo sin identificar',
      subtitle: 'Lee el coche para identificarlo por su VIN.',
    };
  }
  const wmi = vin.slice(0, 3).toUpperCase();
  const make = WMI_MAKES[wmi] ?? null;
  const year = modelYear(vin[9].toUpperCase());
  return {
    identified: true,
    make,
    title: make ?? `Fabricante no reconocido (${wmi})`,
    subtitle: year ? `Año modelo ${year} (según VIN)` : 'Identificado por VIN',
  };
}

export type FaultState = 'unread' | 'ok' | 'attention' | 'problem';

export interface FaultSummary {
  readonly state: FaultState;
  readonly title: string;
  readonly detail: string;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Estado de averías y testigo (MIL) a partir de la última lectura real. */
export function faultSummary(dtc: DtcReport | null, milOn: boolean | null): FaultSummary {
  if (!dtc && milOn === null) {
    return {
      state: 'unread',
      title: 'Aún no has leído el coche',
      detail: 'Conecta el adaptador y pulsa «Leer averías».',
    };
  }
  const stored = dtc?.dtcs.filter((d) => d.status === 'stored').length ?? 0;
  const pending = dtc?.dtcs.filter((d) => d.status === 'pending').length ?? 0;
  const failed = dtc && dtc.errors.length > 0 ? ' Algún modo de lectura no respondió.' : '';
  const pendingNote = pending > 0 ? ` Además, ${plural(pending, 'pendiente', 'pendientes')}.` : '';
  const milNote = milOn === true ? 'Testigo de motor encendido.' : milOn === false ? 'Testigo de motor apagado.' : 'Estado del testigo no leído.';

  if (stored > 0) {
    return { state: 'problem', title: plural(stored, 'avería confirmada', 'averías confirmadas'), detail: `${milNote}${pendingNote}${failed}` };
  }
  if (milOn === true) {
    return { state: 'problem', title: 'Testigo de motor encendido', detail: `Lee las averías para ver la causa.${pendingNote}${failed}` };
  }
  if (pending > 0) {
    return { state: 'attention', title: plural(pending, 'avería pendiente', 'averías pendientes'), detail: `${milNote}${failed}` };
  }
  // UI paso 5b: sin lectura de averías, o con modos sin respuesta y ningún código, no se puede decir «correcto».
  if (!dtc) {
    return { state: 'unread', title: 'Testigo de motor apagado', detail: `Averías no leídas.${failed}` };
  }
  if (dtc.errors.length > 0) {
    return { state: 'unread', title: 'Lectura de averías incompleta', detail: `${milNote}${failed} Vuelve a leer con el contacto dado.` };
  }
  return { state: 'ok', title: 'Sin averías en la última lectura', detail: `${milNote}${failed}` };
}

export type HomeHealthKind = 'battery' | 'coolant';

/** PIDs estándar SAE J1979: 0x42 tensión del módulo de control, 0x05 refrigerante. */
export const HOME_HEALTH_REFS: Readonly<Record<HomeHealthKind, string>> = { battery: 'PID:42', coolant: 'PID:05' };

/** Solo presentación (escala de la barra y decimales); los umbrales son los del catálogo (una sola fuente). */
const DISPLAY: Readonly<Record<HomeHealthKind, { max: number; digits: number }>> = {
  battery: { max: 16, digits: 1 },
  coolant: { max: 130, digits: 0 },
};

const STATE_OF: Readonly<Record<Traffic, HealthState>> = { green: 'ok', amber: 'warn', red: 'danger', grey: 'nodata' };

export interface HomeHealthCard {
  readonly state: HealthState;
  readonly value?: string;
  readonly fraction?: number;
}

/** Lectura en vivo → tarjeta de salud. Sin lectura (o raw sin decodificar) → 'nodata'. */
export function healthCardFromReading(kind: HomeHealthKind, reading: SensorReadingResponseDTO | null | undefined): HomeHealthCard {
  if (!reading || reading.rawHex !== undefined || !Number.isFinite(reading.value)) return { state: 'nodata' };
  const d = DISPLAY[kind];
  const v = reading.value;
  // Umbrales del catálogo (PID 42 según el perfil de alternador, P1-5); sin umbrales → nodata, nunca ok.
  const state = STATE_OF[readingTraffic(getDisplayMeta(HOME_HEALTH_REFS[kind]), v)];
  return { state, value: v.toFixed(d.digits), fraction: Math.max(0, Math.min(1, v / d.max)) };
}
