import { MONITOR_LABEL, type ReadinessStatus } from '@/core/value_objects/readiness';
import { readDtcReport, type DtcReport, type ObdRequester } from '@/application/services/dtc_service';
import { readReadiness } from '@/application/services/pre_itv_service';
import { parseMode01Response } from '@/infrastructure/raw_read_codec';
import { errorMeta } from '@/lib/error_meta';
import { logDecision, logWarn } from '@/lib/logger';
import { worstTraffic, type Traffic } from '@/core/value_objects/traffic';

/** SPEC 0048 — contadores desde el último borrado de averías (null = la ECU no lo soporta). */
export interface ClearCounters {
  readonly warmUpsSinceClear: number | null; // PID 30
  readonly kmSinceClear: number | null; // PID 31
  readonly kmWithMil: number | null; // PID 21
  readonly minutesWithMil: number | null; // PID 4D
  readonly minutesSinceClear: number | null; // PID 4E
}

/** Umbrales (criterio propio, documentado en la SPEC). */
export const USED_CAR_THRESHOLDS = {
  recentClearKmRed: 100,
  recentClearWarmUpsRed: 5,
  recentClearKmAmber: 500,
  recentClearWarmUpsAmber: 20,
  incompleteMonitorsAmber: 2
} as const;

export interface UsedCarCheck {
  readonly id: 'recentClear' | 'monitors' | 'milHistory' | 'storedDtc' | 'pendingDtc';
  readonly label: string;
  readonly traffic: Traffic;
  readonly message: string;
}

export interface UsedCarResult {
  readonly verdict: Traffic;
  readonly checks: readonly UsedCarCheck[];
  readonly counters: ClearCounters;
  readonly vin: string | null;
}

const worst = worstTraffic; // UI paso 5b: no disponible manda sobre correcto

function recentClear(c: ClearCounters, incomplete: number): { traffic: Traffic; message: string } {
  const T = USED_CAR_THRESHOLDS;
  const { kmSinceClear: km, warmUpsSinceClear: wu } = c;
  if (km === null && wu === null) return { traffic: 'grey', message: 'La centralita no informa de cuándo se borraron las averías.' };
  const desc = [km !== null ? `${km} km` : null, wu !== null ? `${wu} arranques en frío` : null].filter(Boolean).join(' y ');
  if ((km !== null && km < T.recentClearKmRed) || (wu !== null && wu < T.recentClearWarmUpsRed)) {
    return {
      traffic: 'red',
      message: `Averías borradas hace solo ${desc}${incomplete > 0 ? ' y con autodiagnósticos sin completar' : ''}. Pide explicaciones al vendedor.`
    };
  }
  if ((km !== null && km < T.recentClearKmAmber) || (wu !== null && wu < T.recentClearWarmUpsAmber)) {
    return { traffic: 'amber', message: `Averías borradas hace ${desc}: relativamente reciente.` };
  }
  return { traffic: 'green', message: `Último borrado de averías hace ${desc}.` };
}

/** SPEC 0048 — regla pura de la revisión de segunda mano; una decisión registrada por comprobación. */
export function evaluateUsedCar(readiness: ReadinessStatus, dtc: DtcReport, counters: ClearCounters, vin: string | null = null): UsedCarResult {
  const T = USED_CAR_THRESHOLDS;
  const incomplete = readiness.monitors.filter((m) => !m.complete);
  const stored = Math.max(dtc.dtcs.filter((d) => d.status === 'stored').length, readiness.dtcCount ?? 0);
  const pending = dtc.dtcs.filter((d) => d.status === 'pending').length;
  const mode03Failed = dtc.errors.some((e) => e.mode === '03');
  const mode07Failed = dtc.errors.some((e) => e.mode === '07');
  const rc = recentClear(counters, incomplete.length);
  const milKm = counters.kmWithMil ?? 0;
  const milMin = counters.minutesWithMil ?? 0;
  const milKnown = counters.kmWithMil !== null || counters.minutesWithMil !== null;
  const checks: UsedCarCheck[] = [
    { id: 'recentClear', label: 'Borrado reciente de averías', ...rc },
    {
      id: 'monitors',
      label: 'Autodiagnósticos',
      traffic: readiness.monitors.length === 0 ? 'grey' : incomplete.length >= T.incompleteMonitorsAmber ? 'amber' : 'green',
      message:
        readiness.monitors.length === 0
          ? 'El coche no informa de monitores.'
          : incomplete.length === 0
            ? 'Completados.'
          : `Sin completar: ${incomplete.map((m) => MONITOR_LABEL[m.id]).join(', ')}.`
    },
    {
      id: 'milHistory',
      label: 'Uso con el testigo encendido',
      traffic: readiness.milOn ? 'red' : !milKnown ? 'grey' : milKm > 0 || milMin > 0 ? 'amber' : 'green',
      message: readiness.milOn
        ? 'El testigo de avería está encendido ahora.'
        : !milKnown
          ? 'La centralita no informa de este dato.'
          : milKm > 0 || milMin > 0
            ? `Ha circulado ${milKm} km / ${milMin} min con el testigo encendido desde el último borrado.`
            : 'No ha circulado con el testigo encendido desde el último borrado.'
    },
    {
      id: 'storedDtc',
      label: 'Averías confirmadas',
      traffic: stored > 0 ? 'red' : mode03Failed ? 'grey' : 'green',
      message: stored > 0 ? `${stored} confirmada(s).` : mode03Failed ? 'No se pudieron leer.' : 'Ninguna.'
    },
    {
      id: 'pendingDtc',
      label: 'Averías pendientes',
      traffic: pending > 0 ? 'amber' : mode07Failed ? 'grey' : 'green',
      message: pending > 0 ? `${pending} pendiente(s).` : mode07Failed ? 'No se pudieron leer.' : 'Ninguna.'
    }
  ];
  logDecision('used_car', { rule: 'recentClear', measured: `${counters.kmSinceClear}km/${counters.warmUpsSinceClear}wu`, threshold: `${T.recentClearKmRed}/${T.recentClearKmAmber}km, ${T.recentClearWarmUpsRed}/${T.recentClearWarmUpsAmber}wu`, result: rc.traffic });
  logDecision('used_car', { rule: 'monitors.incomplete', measured: incomplete.length, threshold: T.incompleteMonitorsAmber, result: checks[1].traffic });
  logDecision('used_car', { rule: 'milHistory', measured: `${milKm}km/${milMin}min/milOn=${readiness.milOn}`, threshold: 0, result: checks[2].traffic });
  logDecision('used_car', { rule: 'storedDtc', measured: stored, threshold: 0, result: checks[3].traffic });
  logDecision('used_car', { rule: 'pendingDtc', measured: pending, threshold: 0, result: checks[4].traffic });
  return { verdict: worst(checks.map((c) => c.traffic)), checks, counters, vin };
}

/** Decodificadores de los contadores (J1979). */
export const COUNTER_PIDS = {
  warmUpsSinceClear: { pid: 0x30, decode: (d: Buffer) => d[0] },
  kmSinceClear: { pid: 0x31, decode: (d: Buffer) => d.readUInt16BE(0) },
  kmWithMil: { pid: 0x21, decode: (d: Buffer) => d.readUInt16BE(0) },
  minutesWithMil: { pid: 0x4d, decode: (d: Buffer) => d.readUInt16BE(0) },
  minutesSinceClear: { pid: 0x4e, decode: (d: Buffer) => d.readUInt16BE(0) }
} as const;

async function readCounter(requester: ObdRequester, pid: number, decode: (d: Buffer) => number): Promise<number | null> {
  try {
    const [resp] = await requester.sendAll(Buffer.from([0x01, pid]));
    return decode(parseMode01Response(resp, pid));
  } catch (error) {
    if (!(error instanceof Error && /NO DATA/.test(error.message))) {
      logWarn('used_car', 'counter read failed', { pid, ...errorMeta(error) });
    }
    return null;
  }
}

/** VIN por modo 09 PID 02 (multi-frame). null si no lo da. Solo se muestra en pantalla; los logs lo enmascaran. */
export async function readVin(requester: ObdRequester): Promise<string | null> {
  try {
    const responses = (await requester.sendAll(Buffer.from([0x09, 0x02]))).filter((r) => r[0] === 0x49 && r[1] === 0x02);
    if (responses.length === 0) return null;
    // CAN: un mensaje multi-frame. No CAN: varias líneas `49 02 0N` + 4 bytes, en orden de N.
    const data =
      responses.length === 1
        ? responses[0].slice(3)
        : Buffer.concat([...responses].sort((a, b) => a[2] - b[2]).map((r) => r.slice(3)));
    const vin = data.toString('latin1').replace(/[^A-HJ-NPR-Z0-9]/g, '');
    return vin.length === 17 ? vin : null;
  } catch {
    return null;
  }
}

/** SPEC 0048 — revisión completa. Llamar dentro de `withTransport`. */
export async function runUsedCarCheck(requester: ObdRequester): Promise<UsedCarResult> {
  const readiness = await readReadiness(requester);
  const counters = {} as Record<keyof ClearCounters, number | null>;
  for (const [key, { pid, decode }] of Object.entries(COUNTER_PIDS) as Array<[keyof ClearCounters, { pid: number; decode: (d: Buffer) => number }]>) {
    counters[key] = await readCounter(requester, pid, decode);
  }
  const dtc = await readDtcReport(requester);
  const vin = await readVin(requester);
  return evaluateUsedCar(readiness, dtc, counters, vin);
}

export const USED_CAR_DISCLAIMER =
  'Orientativo: detecta señales que la centralita guarda (borrados recientes, averías, uso con testigo), ' +
  'no sustituye una inspección mecánica. Comprueba que el VIN coincide con la documentación.';
