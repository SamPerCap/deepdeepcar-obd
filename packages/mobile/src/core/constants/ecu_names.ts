/**
 * SPEC 0057: 11-bit physical ECU addressing (ISO 15765-4). Request ids 7E0..7E7,
 * response id = request + 8 (7E8..7EF). Only the engine (7E0) and the gearbox (7E1)
 * have a conventional J1979 assignment; the rest vary per manufacturer, so they are
 * shown by address instead of guessing.
 *
 * SPEC 0061: the VAG MQB control units behind the gateway J533 use their own 11-bit
 * pairs, response = request + 0x6A (research note 2026-12-05 §1.1).
 */
export const ENGINE_ECU_ADDRESS = '7E0';

/** Physical request addresses swept by multi-ECU discovery (engine first). */
export const PHYSICAL_ECU_ADDRESSES: readonly string[] = ['7E0', '7E1', '7E2', '7E3', '7E4', '7E5', '7E6', '7E7'];

/** A gateway-routed control unit: VCDS/ODIS address word, request/response CAN-IDs and Spanish name. */
export interface VagUnit {
  readonly word: string;
  readonly request: string;
  readonly response: string;
  readonly name: string;
}

/**
 * SPEC 0061 RF1: VAG MQB units (ODIS extract, openpilot #1238, MQB-sniffer, OBDb hdr/rax).
 * TPMS (65) has a single source. Which ones the car has is only known by probing them.
 */
export const VAG_UNITS: readonly VagUnit[] = [
  { word: '19', request: '710', response: '77A', name: 'Pasarela' },
  { word: '17', request: '714', response: '77E', name: 'Cuadro de instrumentos' },
  { word: '08', request: '746', response: '7B0', name: 'Climatización' },
  { word: '03', request: '713', response: '77D', name: 'ABS/ESP' },
  { word: '15', request: '715', response: '77F', name: 'Airbag' },
  { word: '44', request: '712', response: '77C', name: 'Dirección asistida' },
  { word: '09', request: '70E', response: '778', name: 'Electrónica central' },
  { word: '16', request: '70C', response: '776', name: 'Columna de dirección' },
  { word: '10', request: '70A', response: '774', name: 'Ayuda al aparcamiento' },
  { word: '5F', request: '773', response: '7DD', name: 'Infotainment' },
  { word: '65', request: '70B', response: '775', name: 'Presión de neumáticos' }
];

/** SPEC 0061 RF4: every address multi-ECU discovery probes (7E0..7E7, then the gateway units). */
export const DIAGNOSTIC_ECU_ADDRESSES: readonly string[] = [...PHYSICAL_ECU_ADDRESSES, ...VAG_UNITS.map((u) => u.request)];

const NAMES_BY_OFFSET: Readonly<Record<number, string>> = { 0: 'Motor', 1: 'Cambio' };

function unitByRequest(address: string): VagUnit | undefined {
  const upper = address.toUpperCase();
  return VAG_UNITS.find((u) => u.request === upper);
}

/** True for an 11-bit request id 7E0..7E7 (engine/gearbox family, response + 8). */
export function isEngineFamily(address: string): boolean {
  if (!/^[0-9A-F]{3}$/i.test(address)) return false;
  const n = parseInt(address, 16);
  return n >= 0x7e0 && n <= 0x7e7;
}

/** True for the request id of a known gateway-routed unit ('714'); response ids are not requests. */
export function isGatewayUnit(address: string): boolean {
  return unitByRequest(address) !== undefined;
}

/**
 * Response CAN-ID of a physical request address: '7E1' → '7E9', '714' → '77E'.
 * null if the address is neither 7E0..7E7 nor a known unit request.
 */
export function responseIdFor(address: string): string | null {
  const unit = unitByRequest(address);
  if (unit) return unit.response;
  if (!isEngineFamily(address)) return null;
  return (parseInt(address, 16) + 8).toString(16).toUpperCase();
}

/**
 * Human name of an ECU from its request or response id, both families.
 * Unknown ids keep the address they were given: 'Centralita 7EA'.
 */
export function ecuName(address: string): string {
  const upper = address.toUpperCase();
  const unit = VAG_UNITS.find((u) => u.request === upper || u.response === upper);
  if (unit) return unit.name;
  const n = parseInt(upper, 16);
  if (/^[0-9A-F]{3}$/.test(upper) && n >= 0x7e0 && n <= 0x7ef) {
    const name = NAMES_BY_OFFSET[(n - 0x7e0) % 8];
    if (name) return name;
  }
  return `Centralita ${upper}`;
}
