/**
 * SPEC 0047 — estado de los monitores OBD (modo 01 PID 01 "desde borrado" y PID 41 "este ciclo").
 * Layout SAE J1979: A = MIL (bit 7) + nº DTC (bits 0-6); B = continuos (bits 0-2 soportado,
 * 4-6 incompleto) + bit 3 encendido por compresión; C = no continuos soportados; D = incompletos.
 */

export type MonitorId =
  | 'misfire'
  | 'fuelSystem'
  | 'components'
  | 'catalyst'
  | 'heatedCatalyst'
  | 'evap'
  | 'secondaryAir'
  | 'acRefrigerant'
  | 'o2Sensor'
  | 'o2Heater'
  | 'egr'
  | 'nmhcCatalyst'
  | 'noxScr'
  | 'boostPressure'
  | 'exhaustSensor'
  | 'pmFilter';

export interface MonitorState {
  readonly id: MonitorId;
  readonly continuous: boolean;
  readonly complete: boolean;
}

export interface ReadinessStatus {
  readonly milOn: boolean;
  /** Nº de DTC confirmados según la ECU (solo PID 01; null en PID 41). */
  readonly dtcCount: number | null;
  readonly compressionIgnition: boolean;
  /** Solo los monitores SOPORTADOS por el coche. */
  readonly monitors: readonly MonitorState[];
}

const CONTINUOUS: readonly MonitorId[] = ['misfire', 'fuelSystem', 'components'];
const SPARK: readonly MonitorId[] = ['catalyst', 'heatedCatalyst', 'evap', 'secondaryAir', 'acRefrigerant', 'o2Sensor', 'o2Heater', 'egr'];
const COMPRESSION: readonly (MonitorId | null)[] = ['nmhcCatalyst', 'noxScr', null, 'boostPressure', null, 'exhaustSensor', 'pmFilter', 'egr'];

export const MONITOR_LABEL: Readonly<Record<MonitorId, string>> = {
  misfire: 'Fallos de encendido',
  fuelSystem: 'Sistema de combustible',
  components: 'Componentes generales',
  catalyst: 'Catalizador',
  heatedCatalyst: 'Catalizador calefactado',
  evap: 'Vapores de combustible (EVAP)',
  secondaryAir: 'Aire secundario',
  acRefrigerant: 'Refrigerante A/A',
  o2Sensor: 'Sondas lambda',
  o2Heater: 'Calentador de sondas lambda',
  egr: 'EGR / VVT',
  nmhcCatalyst: 'Catalizador NMHC',
  noxScr: 'NOx / SCR',
  boostPressure: 'Presión de sobrealimentación',
  exhaustSensor: 'Sensor de gases de escape',
  pmFilter: 'Filtro de partículas'
};

/** Decodifica los 4 bytes de datos (sin `41 01`). `sinceClear` = PID 01 (true) o PID 41 (false). */
export function decodeReadiness(data: Buffer, sinceClear: boolean): ReadinessStatus {
  if (data.length < 4) throw new Error(`Readiness needs 4 data bytes, got ${data.length}`);
  const [a, b, c, d] = data;
  const compressionIgnition = (b & 0x08) !== 0;
  const monitors: MonitorState[] = [];
  CONTINUOUS.forEach((id, bit) => {
    if (b & (1 << bit)) monitors.push({ id, continuous: true, complete: (b & (1 << (bit + 4))) === 0 });
  });
  const table = compressionIgnition ? COMPRESSION : SPARK;
  table.forEach((id, bit) => {
    if (id && c & (1 << bit)) monitors.push({ id, continuous: false, complete: (d & (1 << bit)) === 0 });
  });
  return {
    milOn: sinceClear ? (a & 0x80) !== 0 : false,
    dtcCount: sinceClear ? a & 0x7f : null,
    compressionIgnition,
    monitors
  };
}

/** Inversa (para tests): construye los 4 bytes desde un estado. */
export function encodeReadiness(status: ReadinessStatus): Buffer {
  let a = (status.milOn ? 0x80 : 0) | ((status.dtcCount ?? 0) & 0x7f);
  let b = status.compressionIgnition ? 0x08 : 0;
  let c = 0;
  let d = 0;
  const table = status.compressionIgnition ? COMPRESSION : SPARK;
  for (const m of status.monitors) {
    const cont = CONTINUOUS.indexOf(m.id);
    if (m.continuous && cont >= 0) {
      b |= 1 << cont;
      if (!m.complete) b |= 1 << (cont + 4);
    } else {
      const bit = table.indexOf(m.id);
      c |= 1 << bit;
      if (!m.complete) d |= 1 << bit;
    }
  }
  a &= 0xff;
  return Buffer.from([a, b, c, d]);
}
