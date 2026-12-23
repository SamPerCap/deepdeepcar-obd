import {
  parseDtcResponses,
  parseFreezeFrameData,
  parseFreezeFrameDtc,
  type Dtc,
  type DtcStatus
} from '@/core/value_objects/dtc';
import { describeDtc, needsBrand, type DtcInfo } from '@/infrastructure/dtc_catalog_loader';
import { readVin } from '@/application/services/vin_reader';
import { isVagVin } from '@/lib/vin_brand';
import { decodeDtcBytes, encodeDtc } from '@/core/value_objects/dtc';
import type { UnitDtcResult } from '@/application/services/unit_dtc_service';
import type { MonitorTest } from '@/core/value_objects/monitor_results';
import { ecuName, ENGINE_ECU_ADDRESS } from '@/core/constants/ecu_names';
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
  /** SPEC 0063 RF4: 'uds' = read from a unit's own fault memory (19 02); absent = 'obd' (modes 03/07/0A). */
  readonly source?: 'obd' | 'uds';
  /** SPEC 0063 RF4: unit name for a UDS DTC («Cuadro de instrumentos»). */
  readonly unitName?: string;
  /** SPEC 0063 RF6: also reported by mode 0A (permanent DTC: survives a clear until the monitor passes). */
  readonly permanent?: boolean;
  /** SPEC 0063: full UDS code with failure type («B1234-1B»), its status byte and `19 06` raw hex. */
  readonly udsCode?: string;
  readonly udsStatus?: number;
  readonly extendedHex?: string;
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
  /** SPEC 0063 RF2: per-unit fault-memory result (absent in reports that did not read the units). */
  readonly units?: readonly UnitDtcResult[];
  /** SPEC 0063 RF5: mode 06 results; null = the engine does not offer mode 06; absent = not read. */
  readonly monitors?: readonly MonitorTest[] | null;
  /** SPEC 0086 RF3: the VIN is from the Volkswagen group; absent = no code needed to know. */
  readonly vag?: boolean;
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

/** SPEC 0063 RF6: a negative answer (`7F mode nrc`) from one ECU is that ECU saying «not supported». */
const isNegative = (data: Buffer): boolean => data.length > 0 && data[0] === 0x7f;

async function readMode(requester: ObdRequester, mode: 0x03 | 0x07 | 0x0a, errors: DtcReport['errors'][number][]): Promise<TaggedDtc[]> {
  try {
    if (requester.sendAllEcu) {
      const messages = (await requester.sendAllEcu(request(mode))).filter((m) => !isNegative(m.data));
      return messages.flatMap((m) => parseDtcResponses([m.data], mode + 0x40).map((d) => ({ ...d, ecu: m.ecu })));
    }
    const responses = (await requester.sendAll(request(mode))).filter((r) => !isNegative(r));
    return parseDtcResponses(responses, mode + 0x40).map((d) => ({ ...d, ecu: null }));
  } catch (error) {
    if (isNoData(error)) return []; // some ECUs answer NO DATA when there are no codes
    if (mode === 0x0a) {
      // SPEC 0063 RF6: mode 0A is optional on EU cars (NRC 0x11 seen on two of them): silently absent.
      logInfo('dtc_service', 'mode 0A not read', errorMeta(error));
      return [];
    }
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
  const permanent = await readMode(requester, 0x0a, errors);
  const key = (d: TaggedDtc): string => `${d.ecu ?? ''}:${d.code}`;
  const storedCodes = new Set(stored.map(key));
  const pendingCodes = new Set(pending.map(key));
  const permanentCodes = new Set(permanent.map(key));
  const withEcu = (d: TaggedDtc) => (d.ecu === null ? {} : { ecu: d.ecu });
  const withPermanent = (d: TaggedDtc) => (permanentCodes.has(key(d)) ? { permanent: true } : {});
  const vag = [...stored, ...pending, ...permanent].some(needsBrand) ? isVagVin(await readVin(requester)) : undefined;
  const describe = (d: TaggedDtc) => describeDtc({ code: d.code, system: d.system, generic: d.generic }, { vag });
  const dtcs: ReportedDtc[] = [
    ...stored.map((d) => ({ ...describe(d), status: 'stored' as const, ...withEcu(d), ...withPermanent(d) })),
    ...pending.filter((d) => !storedCodes.has(key(d))).map((d) => ({ ...describe(d), status: 'pending' as const, ...withEcu(d), ...withPermanent(d) })),
    // A permanent DTC missing from 03/07 (e.g. after a clear) is still a stored fault.
    ...permanent
      .filter((d) => !storedCodes.has(key(d)) && !pendingCodes.has(key(d)))
      .map((d) => ({ ...describe(d), status: 'stored' as const, ...withEcu(d), permanent: true }))
  ];
  const freezeFrame = dtcs.length > 0 ? await readFreezeFrame(requester) : null;
  logInfo('dtc_service', 'DTC report', {
    stored: stored.map(key),
    pending: pending.map(key),
    permanent: permanent.map(key),
    freezeFrameDtc: freezeFrame?.dtc?.code ?? null,
    errors: errors.length
  });
  return { dtcs, freezeFrame, errors, ...(vag === undefined ? {} : { vag }) };
}

/** SPEC 0063 RF4: text of a UDS DTC whose code the catalog does not describe (no invented texts). */
export const ASK_A_WORKSHOP_TEXT = 'Consulta el código con un taller';

/**
 * SPEC 0063 RF4: the OBD report + every unit's fault memory + mode 06. A UDS DTC is added to `dtcs`
 * with `source: 'uds'`, unless it is the engine's own code already reported by 03/07/0A (same SAE
 * code from the engine): that one is kept once, as the OBD entry. The catalog describes what it
 * knows (Volkswagen codes only if `report.vag`); an unknown B/C code shows «Consulta el código con
 * un taller».
 * Confirmed (status bit 3) → 'stored', otherwise 'pending'.
 */
export function mergeUnitDtcs(report: DtcReport, units: readonly UnitDtcResult[], monitors: readonly MonitorTest[] | null): DtcReport {
  const fromEngine = (ecu: string | null | undefined): boolean => ecu === undefined || ecu === null || ecu.toUpperCase() === '7E8';
  const engineObdCodes = new Set(report.dtcs.filter((d) => d.source !== 'uds' && fromEngine(d.ecu)).map((d) => d.code));
  const extra: ReportedDtc[] = [];
  for (const unit of units) {
    for (const entry of unit.dtcs) {
      if (unit.ecu.toUpperCase() === ENGINE_ECU_ADDRESS && engineObdCodes.has(entry.saeCode)) continue;
      const sae = decodeDtcBytes(...encodeDtc(entry.saeCode));
      const described = describeDtc(sae, { vag: report.vag });
      const info = described.known || sae.system === 'P' || sae.system === 'U' ? described : { ...described, description: ASK_A_WORKSHOP_TEXT };
      extra.push({
        ...info,
        status: (entry.statusByte & 0x08) !== 0 ? 'stored' : 'pending',
        ecu: unit.ecu,
        source: 'uds',
        unitName: unit.unitName,
        udsCode: entry.code,
        udsStatus: entry.statusByte,
        ...(entry.extendedHex ? { extendedHex: entry.extendedHex } : {})
      });
    }
  }
  return { ...report, dtcs: [...report.dtcs, ...extra], units, monitors };
}
