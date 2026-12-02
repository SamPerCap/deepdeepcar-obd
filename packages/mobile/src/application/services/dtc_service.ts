import {
  parseDtcResponses,
  parseFreezeFrameData,
  parseFreezeFrameDtc,
  type Dtc,
  type DtcStatus
} from '@/core/value_objects/dtc';
import { describeDtc, type DtcInfo } from '@/infrastructure/dtc_catalog_loader';
import { errorMeta } from '@/lib/error_meta';
import { logInfo, logWarn } from '@/lib/logger';

/**
 * Puerto mínimo hacia el ELM327 (lo cumple `Elm327DeviceConnector`). El
 * llamante es responsable de ejecutarlo dentro del mutex (`withTransport`).
 * SOLO LECTURA: este servicio nunca envía modo 04 (borrado).
 */
export interface ObdRequester {
  sendAll(request: Buffer): Promise<Buffer[]>;
  /** P1-1: respuestas con el CAN-ID de la ECU (null sin cabeceras). Opcional: los dobles de test pueden omitirlo. */
  sendAllEcu?(request: Buffer): Promise<{ ecu: string | null; data: Buffer }[]>;
}

export interface ReportedDtc extends DtcInfo {
  readonly status: DtcStatus;
  /** P1-1: CAN-ID de la ECU que lo reporta ('7E8'); null si el adaptador no da cabeceras. */
  readonly ecu?: string | null;
}

/** P1-1: nombre habitual de la ECU según su CAN-ID de respuesta (asignación típica J1979, no garantizada). */
export function ecuLabel(ecu: string | null | undefined): string | null {
  if (!ecu) return null;
  const names: Record<string, string> = { '7E8': 'Motor', '7E9': 'Cambio' };
  return names[ecu] ?? `Centralita ${ecu}`;
}

type TaggedDtc = Dtc & { ecu: string | null };

export interface FreezeFrameValue {
  readonly pid: number;
  readonly data: Buffer;
}

export interface FreezeFrame {
  readonly dtc: Dtc | null;
  readonly values: readonly FreezeFrameValue[];
}

export interface DtcReport {
  readonly dtcs: readonly ReportedDtc[];
  readonly freezeFrame: FreezeFrame | null;
  /** Modos que fallaron (p. ej. ECU que no implementa 07), para mostrarlo en vez de ocultarlo. */
  readonly errors: readonly { mode: string; error: string }[];
}

/** PIDs del freeze frame que se piden si la ECU los guarda (los que sirven para entender la avería). */
export const FREEZE_FRAME_PIDS: readonly number[] = [0x04, 0x05, 0x06, 0x07, 0x0b, 0x0c, 0x0d, 0x0f, 0x11];

const READ_ONLY_MODES = new Set([0x01, 0x02, 0x03, 0x07, 0x09, 0x0a]);
function request(...bytes: number[]): Buffer {
  if (!READ_ONLY_MODES.has(bytes[0])) throw new Error(`Mode 0x${bytes[0].toString(16)} is not allowed (read-only app)`);
  return Buffer.from(bytes);
}

function isNoData(error: unknown): boolean {
  return error instanceof Error && /NO DATA/.test(error.message);
}

async function readMode(requester: ObdRequester, mode: 0x03 | 0x07, errors: DtcReport['errors'][number][]): Promise<TaggedDtc[]> {
  try {
    if (requester.sendAllEcu) {
      const messages = await requester.sendAllEcu(request(mode));
      return messages.flatMap((m) => parseDtcResponses([m.data], mode + 0x40).map((d) => ({ ...d, ecu: m.ecu })));
    }
    return parseDtcResponses(await requester.sendAll(request(mode)), mode + 0x40).map((d) => ({ ...d, ecu: null }));
  } catch (error) {
    if (isNoData(error)) return []; // algunas ECU responden NO DATA cuando no hay códigos
    logWarn('dtc_service', 'DTC mode read failed', { mode: `0${mode}`, ...errorMeta(error) });
    errors.push({ mode: `0${mode}`, error: errorMeta(error).errorMessage });
    return [];
  }
}

/** Freeze frame 0: DTC que lo disparó + PIDs disponibles. null si no hay freeze frame guardado. */
export async function readFreezeFrame(requester: ObdRequester): Promise<FreezeFrame | null> {
  let dtc: Dtc | null;
  try {
    const [resp] = await requester.sendAll(request(0x02, 0x02, 0x00));
    dtc = parseFreezeFrameDtc(resp);
  } catch (error) {
    if (!isNoData(error)) logWarn('dtc_service', 'freeze frame DTC read failed', errorMeta(error));
    return null;
  }
  if (!dtc) return null;
  const values: FreezeFrameValue[] = [];
  for (const pid of FREEZE_FRAME_PIDS) {
    try {
      const [resp] = await requester.sendAll(request(0x02, pid, 0x00));
      values.push({ pid, data: parseFreezeFrameData(resp, pid) });
    } catch (error) {
      if (!isNoData(error)) logWarn('dtc_service', 'freeze frame PID read failed', { pid, ...errorMeta(error) });
    }
  }
  return { dtc, values };
}

/**
 * SPEC 0046 — lee DTC confirmados (03) y pendientes (07), los describe con el
 * catálogo propio y, si hay alguno, el freeze frame (02). Un DTC que aparece en
 * ambos modos se reporta como `stored`.
 */
export async function readDtcReport(requester: ObdRequester): Promise<DtcReport> {
  const errors: DtcReport['errors'][number][] = [];
  const stored = await readMode(requester, 0x03, errors);
  const pending = await readMode(requester, 0x07, errors);
  const key = (d: TaggedDtc): string => `${d.ecu ?? ''}:${d.code}`;
  const storedCodes = new Set(stored.map(key));
  const withEcu = (d: TaggedDtc) => (d.ecu === null ? {} : { ecu: d.ecu });
  const dtcs: ReportedDtc[] = [
    ...stored.map((d) => ({ ...describeDtc({ code: d.code, system: d.system, generic: d.generic }), status: 'stored' as const, ...withEcu(d) })),
    ...pending.filter((d) => !storedCodes.has(key(d))).map((d) => ({ ...describeDtc({ code: d.code, system: d.system, generic: d.generic }), status: 'pending' as const, ...withEcu(d) }))
  ];
  const freezeFrame = dtcs.length > 0 ? await readFreezeFrame(requester) : null;
  logInfo('dtc_service', 'DTC report', {
    stored: stored.map(key),
    pending: pending.map(key),
    freezeFrameDtc: freezeFrame?.dtc?.code ?? null,
    errors: errors.length
  });
  return { dtcs, freezeFrame, errors };
}
