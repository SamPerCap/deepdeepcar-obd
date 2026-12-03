/**
 * SPEC 0057: tells whether an ECU answers at a physical address (multi-ECU discovery).
 * One cheap request per address; absent ECUs are skipped without a DID sweep.
 */
export interface IEcuPresenceProbe {
  isPresent(ecuAddress: string): Promise<boolean>;
}
