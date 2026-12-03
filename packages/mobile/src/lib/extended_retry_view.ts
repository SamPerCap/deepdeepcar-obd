import type { EcuRetryResult } from '@/application/services/extended_session_retry';
import { ecuName } from '@/core/constants/ecu_names';

const datos = (n: number): string => (n === 1 ? '1 dato' : `${n} datos`);
const stillProtected = (n: number): string => (n === 1 ? '1 dato sigue protegido' : `${n} datos siguen protegidos`);

/** SPEC 0057: plain-Spanish summary of «Reintentar en sesión extendida», one sentence per ECU. */
export function retrySummaryText(results: readonly EcuRetryResult[]): string {
  if (results.length === 0) return 'No hay datos protegidos que reintentar.';
  return results
    .map((r) => {
      const name = ecuName(r.ecuAddress);
      if (r.sessionRejected) return `${name}: no acepta la sesión extendida; sus datos siguen protegidos.`;
      if (r.promoted.length === 0) return `${name}: ningún dato nuevo; ${stillProtected(r.stillProtected)}.`;
      const rest = r.stillProtected > 0 ? ` ${stillProtected(r.stillProtected)}.` : '';
      return `${name}: ${r.promoted.length === 1 ? 'se ha desbloqueado 1 dato' : `se han desbloqueado ${datos(r.promoted.length)}`}.${rest}`;
    })
    .join('\n');
}
