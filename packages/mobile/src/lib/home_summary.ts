/**
 * Audit 2026-11-29, block C (U1): pure logic of the Home summary.
 * Home only shows what has been read from the car; without data, it says so.
 */
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import type { DtcReport } from '@/application/services/dtc_service';
import type { HealthState } from '@/components/HealthCard';
import { getDisplayMeta, readingTraffic } from '@/lib/sensor_display_catalog';
import type { Traffic } from '@/core/value_objects/traffic';

/** WMI (first 3 characters of the VIN) → manufacturer. Short list of common brands in Spain. */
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

/** VIN position 10: digits 1-9 = 2001-2009; letters (without I, O, Q, U, Z) = 2010-2030. */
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

/** Vehicle from the VIN (mode 09 02). Never invents a model. */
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

/** State in words + icon, not color alone (U6, UI step 5b): Correcto / Revisar / Problema / No disponible. */
export const FAULT_STATE_WORD: Record<FaultState, string> = { unread: 'No disponible', ok: 'Correcto', attention: 'Revisar', problem: 'Problema' };
export const FAULT_STATE_ICON: Record<FaultState, string> = { unread: '?', ok: '✓', attention: '!', problem: '✕' };

export interface FaultSummary {
  readonly state: FaultState;
  readonly title: string;
  readonly detail: string;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Fault and warning light (MIL) state from the last real reading. */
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
  // SPEC 0063: a unit that could not be read (not one that does not offer its memory) makes the read incomplete.
  const unreadUnits = dtc?.units?.filter((u) => u.outcome !== 'ok' && u.outcome !== 'not_offered').length ?? 0;
  const failed =
    (dtc && dtc.errors.length > 0 ? ' Algún modo de lectura no respondió.' : '') +
    (unreadUnits > 0 ? ` ${plural(unreadUnits, 'centralita no se pudo leer', 'centralitas no se pudieron leer')}.` : '');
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
  // UI step 5b: without a fault reading, or with unanswered modes and no code, «correcto» cannot be claimed.
  if (!dtc) {
    return { state: 'unread', title: 'Testigo de motor apagado', detail: `Averías no leídas.${failed}` };
  }
  if (dtc.errors.length > 0 || unreadUnits > 0) {
    return { state: 'unread', title: 'Lectura de averías incompleta', detail: `${milNote}${failed} Vuelve a leer con el contacto dado.` };
  }
  return { state: 'ok', title: 'Sin averías en la última lectura', detail: `${milNote}${failed}` };
}

export type HomeHealthKind = 'battery' | 'coolant';

/** SAE J1979 standard PIDs: 0x42 control module voltage, 0x05 coolant. */
export const HOME_HEALTH_REFS: Readonly<Record<HomeHealthKind, string>> = { battery: 'PID:42', coolant: 'PID:05' };

/** Presentation only (bar scale and decimals); the thresholds are the catalog's (single source). */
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

/** Live reading → health card. No reading (or undecoded raw) → 'nodata'. */
export function healthCardFromReading(kind: HomeHealthKind, reading: SensorReadingResponseDTO | null | undefined): HomeHealthCard {
  if (!reading || reading.rawHex !== undefined || !Number.isFinite(reading.value)) return { state: 'nodata' };
  const d = DISPLAY[kind];
  const v = reading.value;
  // Catalog thresholds (PID 42 per the alternator profile, P1-5); no thresholds → nodata, never ok.
  const state = STATE_OF[readingTraffic(getDisplayMeta(HOME_HEALTH_REFS[kind]), v)];
  return { state, value: v.toFixed(d.digits), fraction: Math.max(0, Math.min(1, v / d.max)) };
}
