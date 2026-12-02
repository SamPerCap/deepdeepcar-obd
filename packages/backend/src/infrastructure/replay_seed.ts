/**
 * Seed data for the ReplayDeviceConnector (SPEC 0010). Maps a DID's 2 wire
 * bytes (as sent by UDSHandler in `22 hi lo`) to the raw data bytes the ECU
 * would return, so the scripted `62 hi lo <data>` flows through the real ODX
 * translator and yields a plausible value. Kept as data (not logic) so tuning
 * the harness is a one-line edit — the connector holds no hardcoded values.
 *
 * Keys are the 2-byte DID as a 4-hex-char string ('0093'), matching the bytes
 * `MapDidCodec.defaultDidMap()` produces (IDE00193 → [0x00,0x93], etc.).
 */
export interface ReplaySensorScript {
  /** Raw data bytes appended after the `62 hi lo` echo. */
  data: number[];
  /** If set, respond with a UDS negative response (7F 22 <nrc>) instead. */
  negativeNrc?: number;
}

/** Builds the map key from the two DID wire bytes. */
export function didKey(hi: number, lo: number): string {
  return `${hi.toString(16).padStart(2, '0')}${lo.toString(16).padStart(2, '0')}`;
}

/**
 * Default script. Values chosen to land inside each sensor's ODX normalRange:
 * - IDE00193 (00 93): raw 0x18=24, LINEAR scale 0.5 → 12 bar (range 5–16).
 * - IDE00201 (00 01): raw 0x96=150, LINEAR scale 1 → 150 mA (range 0–300).
 */
export function defaultReplaySeed(): ReadonlyMap<string, ReplaySensorScript> {
  return new Map<string, ReplaySensorScript>([
    [didKey(0x00, 0x93), { data: [0x18] }],
    [didKey(0x00, 0x01), { data: [0x96] }]
  ]);
}
