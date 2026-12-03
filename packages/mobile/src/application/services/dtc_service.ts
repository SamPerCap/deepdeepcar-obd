import {
  parseDtcResponses,
  parseFreezeFrameData,
  parseFreezeFrameDtc,
  type Dtc,
  type DtcStatus
} from '@/core/value_objects/dtc';
import { describeDtc, type DtcInfo } from '@/infrastructure/dtc_catalog_loader';
import { ecuName } from '@/core/constants/ecu_names';
import { errorMeta } from '@/lib/error_meta';
import { logInfo, logWarn } from '@/lib/logger';

/**
 * Minimal port towards the ELM327 (fulfilled by `Elm327DeviceConnector`). The
 * caller is responsible for running it inside the mutex (`withTransport`).
 * READ ONLY: this service never sends mode 04 (clear).
 */
export interface ObdRequester {
  sendAll(request: Buffer): Promise<Buffer[]>;
  /** Audit P1-1: responses with the ECU CAN-ID (null without headers). Optional: test doubles may omit it. */
  sendAllEcu?(request: Buffer): Promise<{ ecu: string | null; data: Buffer }[]>;
}

export interface ReportedDtc extends DtcInfo {
  readonly status: DtcStatus;
  /** Audit P1-1: CAN-ID of the ECU reporting it ('7E8'); null if the adapter gives no headers. */
  readonly ecu?: string | null;
}

/** Audit P1-1: usual ECU name by its response CAN-ID (typical J1979 assignment, not guaranteed). */
export function ecuLabel(ecu: string | null | undefined): string | null {
  if (!ecu) return null;
  return ecuName(ecu); // SPEC 0057: one naming table for DTCs and discovery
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
  /** Modes that failed (e.g. ECU not implementing 07), to show it instead of hiding it. */
  readonly errors: readonly { mode: string; error: string }[];
}

/** Freeze frame PIDs requested if the ECU stores them (those useful to understand the fault). */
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
    if (isNoData(error)) return []; // some ECUs answer NO DATA when there are no codes
    logWarn('dtc_service', 'DTC mode read failed', { mode: `0${mode}`, ...errorMeta(error) });
    errors.push({ mode: `0${mode}`, error: errorMeta(error).errorMessage });
    return [];
  }
}

/** Freeze frame 0: the DTC that triggered it + available PIDs. null if there is no stored freeze frame. */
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
 * SPEC 0046 — reads confirmed (03) and pending (07) DTCs, describes them with the
 * own catalog and, if there are any, the freeze frame (02). A DTC that appears in
 * both modes is reported as `stored`.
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
