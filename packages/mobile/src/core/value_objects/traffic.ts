/** Semáforo genérico de los casos de uso de diagnóstico (0047-0052). Dominio puro: la UI decide colores y textos (P1-10). */
export type Traffic = 'green' | 'amber' | 'red' | 'grey';

/**
 * Peor estado de un conjunto, con «No disponible» (grey) por encima de «Correcto» (green): un dato
 * ausente nunca deja el veredicto en verde (UI paso 5b). Lista vacía → grey.
 */
const SEVERITY_ORDER: readonly Traffic[] = ['red', 'amber', 'grey', 'green'];
export function worstTraffic(ts: readonly Traffic[]): Traffic {
  return SEVERITY_ORDER.find((t) => ts.includes(t)) ?? 'grey';
}
