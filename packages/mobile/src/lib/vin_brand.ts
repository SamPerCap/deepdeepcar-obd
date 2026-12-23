/** World manufacturer identifiers (first 3 VIN characters) of the Volkswagen group. */
const VAG_WMI: ReadonlySet<string> = new Set([
  'VSS', 'VSE', 'VWV', // SEAT, Volkswagen Spain
  'WVW', 'WVG', 'WV1', 'WV2', 'WV3', // Volkswagen
  'WAU', 'WA1', 'WUA', 'TRU', // Audi
  'TMB', // Škoda
  '1VW', '3VW', '9BW', '8AW', 'AAV', 'LSV', 'LFV' // Volkswagen plants outside Europe
]);

/** SPEC 0086 RF3: without a VIN the brand is unknown, so it does not count as Volkswagen group. */
export function isVagVin(vin: string | null): boolean {
  return vin !== null && VAG_WMI.has(vin.slice(0, 3).toUpperCase());
}
