import { DIAGNOSTIC_ECU_ADDRESSES } from '@/core/constants/ecu_names';

/** Diagnostic code discovery defaults (SPEC 0017/0028). Per-call operator decisions, NO process.env. */
export interface DiscoveryOptions {
  didRange: { start: number; end: number };
  delayMs: number;
  includePidScan: boolean;
  /** SPEC 0057: physical ECUs swept by discoverAll (engine first; the others DIDs only). SPEC 0061: plus the gateway units (presence only). */
  ecuAddresses: readonly string[];
  signal?: AbortSignal;
}
export const DEFAULT_DISCOVERY_OPTIONS: DiscoveryOptions = {
  didRange: { start: 0x0000, end: 0x00ff },
  delayMs: 30,
  includePidScan: true,
  ecuAddresses: DIAGNOSTIC_ECU_ADDRESSES
};
