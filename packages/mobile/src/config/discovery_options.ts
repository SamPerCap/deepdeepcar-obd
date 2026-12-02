/** Diagnostic code discovery defaults (SPEC 0017/0028). Per-call operator decisions, NO process.env. */
export interface DiscoveryOptions {
  didRange: { start: number; end: number };
  delayMs: number;
  includePidScan: boolean;
  signal?: AbortSignal;
}
export const DEFAULT_DISCOVERY_OPTIONS: DiscoveryOptions = {
  didRange: { start: 0x0000, end: 0x00ff },
  delayMs: 30,
  includePidScan: true
};
