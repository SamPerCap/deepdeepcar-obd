/**
 * SPEC 0057: 11-bit physical ECU addressing (ISO 15765-4). Request ids 7E0..7E7,
 * response id = request + 8 (7E8..7EF). Only the engine (7E0) and the gearbox (7E1)
 * have a conventional J1979 assignment; the rest vary per manufacturer, so they are
 * shown by address instead of guessing.
 */
export const ENGINE_ECU_ADDRESS = '7E0';

/** Physical request addresses swept by multi-ECU discovery (engine first). */
export const PHYSICAL_ECU_ADDRESSES: readonly string[] = ['7E0', '7E1', '7E2', '7E3', '7E4', '7E5', '7E6', '7E7'];

const NAMES_BY_OFFSET: Readonly<Record<number, string>> = { 0: 'Motor', 1: 'Cambio' };

/** Response CAN-ID of a physical request address: '7E1' → '7E9'. null if not an 11-bit 7E0..7E7 address. */
export function responseIdFor(address: string): string | null {
  const n = parseInt(address, 16);
  if (!/^[0-9A-F]{3}$/i.test(address) || n < 0x7e0 || n > 0x7e7) return null;
  return (n + 8).toString(16).toUpperCase();
}

/**
 * Human name of an ECU from its request (7E0..7E7) or response (7E8..7EF) id.
 * Unknown ids keep the address they were given: 'Centralita 7EA'.
 */
export function ecuName(address: string): string {
  const upper = address.toUpperCase();
  const n = parseInt(upper, 16);
  if (/^[0-9A-F]{3}$/.test(upper) && n >= 0x7e0 && n <= 0x7ef) {
    const name = NAMES_BY_OFFSET[(n - 0x7e0) % 8];
    if (name) return name;
  }
  return `Centralita ${upper}`;
}
