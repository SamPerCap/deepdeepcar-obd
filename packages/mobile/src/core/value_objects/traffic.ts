/** Generic traffic light of the diagnostic use cases (0047-0052). Pure domain: the UI decides colours and texts (Audit P1-10). */
export type Traffic = 'green' | 'amber' | 'red' | 'grey';

/**
 * Worst status of a set, with «No disponible» (grey) above «Correcto» (green): a missing
 * datum never leaves the verdict green (UI step 5b). Empty list → grey.
 */
const SEVERITY_ORDER: readonly Traffic[] = ['red', 'amber', 'grey', 'green'];
export function worstTraffic(ts: readonly Traffic[]): Traffic {
  return SEVERITY_ORDER.find((t) => ts.includes(t)) ?? 'grey';
}
