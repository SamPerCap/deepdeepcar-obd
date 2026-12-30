/** Addresses of the connections without a car. Dependency-free: stores and guards import it without the pipes. */
/** Dummy address with which the UI connects in demo mode (there is no adapter). */
export const DEMO_ADDRESS = 'DEMO';
/** Address prefix of the ECU simulator: `SIM:<scenario>` (no adapter). */
export const SIM_ADDRESS_PREFIX = 'SIM:';

export function isOfflineAddress(address: string): boolean {
  return address === DEMO_ADDRESS || address.startsWith(SIM_ADDRESS_PREFIX);
}
