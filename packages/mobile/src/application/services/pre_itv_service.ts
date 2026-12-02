import { decodeReadiness, MONITOR_LABEL, type ReadinessStatus } from '@/core/value_objects/readiness';
import { readDtcReport, type DtcReport, type ObdRequester } from '@/application/services/dtc_service';
import { parseMode01Response } from '@/infrastructure/raw_read_codec';
import { errorMeta } from '@/lib/error_meta';
import { logDecision, logWarn } from '@/lib/logger';
import { worstTraffic, type Traffic } from '@/core/value_objects/traffic';

export interface PreItvCheck {
  readonly id: 'mil' | 'storedDtc' | 'pendingDtc' | 'monitors';
  readonly traffic: Traffic;
  readonly message: string;
}

export interface PreItvResult {
  readonly verdict: Traffic;
  readonly checks: readonly PreItvCheck[];
  readonly readiness: ReadinessStatus;
  readonly dtc: DtcReport;
}

/**
 * Monitores incompletos que se toleran antes de pasar a ámbar. 0: criterio
 * conservador (la ITV española valora MIL y DTC; el criterio sobre monitores
 * no está confirmado, roadmap duda 5).
 */
export const MAX_INCOMPLETE_MONITORS = 0;


/** SPEC 0047 — regla pura del pre-ITV; registra cada decisión. */
export function evaluatePreItv(readiness: ReadinessStatus, dtc: DtcReport): Omit<PreItvResult, 'readiness' | 'dtc'> {
  // La ECU también cuenta los confirmados en PID 01: se usa el mayor por si el modo 03 se quedó corto.
  const stored = Math.max(dtc.dtcs.filter((d) => d.status === 'stored').length, readiness.dtcCount ?? 0);
  const mode03Failed = dtc.errors.some((e) => e.mode === '03');
  const pending = dtc.dtcs.filter((d) => d.status === 'pending').length;
  const mode07Failed = dtc.errors.some((e) => e.mode === '07');
  const incomplete = readiness.monitors.filter((m) => !m.complete);
  const checks: PreItvCheck[] = [
    {
      id: 'mil',
      traffic: readiness.milOn ? 'red' : 'green',
      message: readiness.milOn ? 'Testigo de avería (MIL) encendido.' : 'Testigo de avería apagado.'
    },
    {
      id: 'storedDtc',
      traffic: stored > 0 ? 'red' : mode03Failed ? 'amber' : 'green',
      message:
        stored > 0
          ? `${stored} avería(s) confirmada(s).`
          : mode03Failed
            ? 'No se pudieron leer las averías confirmadas: repite la prueba.'
            : 'Sin averías confirmadas.'
    },
    {
      id: 'pendingDtc',
      traffic: pending > 0 ? 'amber' : mode07Failed ? 'grey' : 'green',
      message:
        pending > 0
          ? `${pending} avería(s) pendiente(s) de confirmar.`
          : mode07Failed
            ? 'No se pudieron leer las averías pendientes.'
            : 'Sin averías pendientes.'
    },
    {
      id: 'monitors',
      traffic: readiness.monitors.length === 0 ? 'grey' : incomplete.length > MAX_INCOMPLETE_MONITORS ? 'amber' : 'green',
      message:
        readiness.monitors.length === 0
          ? 'El coche no informa de monitores.'
          : incomplete.length === 0
            ? 'Todos los autodiagnósticos completados.'
            : `Autodiagnósticos sin completar: ${incomplete.map((m) => MONITOR_LABEL[m.id]).join(', ')}. ` +
              'Suele pasar tras desconectar la batería o borrar averías: conduce 2-3 días variados y repite.'
    }
  ];
  logDecision('pre_itv', { rule: 'mil', measured: readiness.milOn, threshold: false, result: checks[0].traffic });
  logDecision('pre_itv', { rule: 'storedDtc', measured: stored, threshold: 0, result: checks[1].traffic });
  logDecision('pre_itv', { rule: 'pendingDtc', measured: pending, threshold: 0, result: checks[2].traffic });
  logDecision('pre_itv', {
    rule: 'monitors.incomplete',
    measured: incomplete.length,
    threshold: MAX_INCOMPLETE_MONITORS,
    result: checks[3].traffic,
    incomplete: incomplete.map((m) => m.id)
  });
  const verdict = worstTraffic(checks.map((c) => c.traffic)); // UI paso 5b
  return { verdict, checks };
}

/** Lee PID 01 (monitores desde borrado). */
export async function readReadiness(requester: ObdRequester): Promise<ReadinessStatus> {
  const [resp] = await requester.sendAll(Buffer.from([0x01, 0x01]));
  try {
    return decodeReadiness(parseMode01Response(resp, 0x01), true);
  } catch (error) {
    logWarn('pre_itv', 'PID 01 unparseable', { rawHex: resp.toString('hex'), ...errorMeta(error) });
    throw error;
  }
}

/** SPEC 0047 — monitores + DTC → veredicto pre-ITV. Llamar dentro de `withTransport`. */
export async function runPreItv(requester: ObdRequester): Promise<PreItvResult> {
  const readiness = await readReadiness(requester);
  const dtc = await readDtcReport(requester);
  return { ...evaluatePreItv(readiness, dtc), readiness, dtc };
}

export const PRE_ITV_DISCLAIMER =
  'Orientativo: comprueba lo que la ITV puede leer por OBD (testigo, averías y autodiagnósticos), ' +
  'pero no garantiza el resultado. La inspección valora además emisiones, frenos, luces y el resto del vehículo.';
