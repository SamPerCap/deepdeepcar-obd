import { isActiveUdsDtc, parseUdsDtcList, UdsDtcParseError, type UdsDtc } from '@/core/value_objects/uds_dtc';
import { ecuName, ENGINE_ECU_ADDRESS } from '@/core/constants/ecu_names';
import { AdapterUnsupportedError } from '@/core/exceptions/adapter_unsupported_error';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { errorMeta } from '@/lib/error_meta';
import { logInfo, logWarn } from '@/lib/logger';

/**
 * SPEC 0063 RF2 — fault memory of every control unit (UDS ReadDTCInformation 0x19).
 *
 * `19 02 FF` (reportDTCByStatusMask, every status bit) per unit, then `19 06 <DTC> FF` (extended data)
 * for each confirmed DTC, kept as raw hex (VAG layout unverified, research note §4.2). Read-only.
 * 0x19 is allowed in the default session (ISO 14229-1 Table 23), so no session is opened: a gateway
 * unit is read like its catalog DIDs (SPEC 0062), the engine without disturbing the live session.
 */
export interface UnitDtcPorts {
  /** One physical UDS request to `ecu`; a negative answer comes back as `7F sid nrc` bytes. Its own mutex op. */
  request(ecu: string, data: Buffer): Promise<Buffer>;
}

/**
 * ok: the unit answered its list (possibly empty) · not_offered: NRC 0x11/0x12/0x31 (it does not
 * offer its fault memory this way) · too_long: multi-frame answer the adapter cannot carry ·
 * unreachable: the adapter cannot filter one unit's answers (AT CRA rejected) ·
 * no_answer: NO DATA / timeout · error: any other negative answer or an unreadable list.
 */
export type UnitDtcOutcome = 'ok' | 'not_offered' | 'too_long' | 'unreachable' | 'no_answer' | 'error';

export interface UnitDtcEntry {
  /** «B1234-1B». */
  readonly code: string;
  /** The SAE part («B1234»), used for the description and the dedupe against modes 03/07. */
  readonly saeCode: string;
  readonly statusByte: number;
  /** `19 06` answer as hex (only for confirmed DTCs that answered positively). */
  readonly extendedHex?: string;
}

export interface UnitDtcResult {
  readonly ecu: string;
  readonly unitName: string;
  readonly outcome: UnitDtcOutcome;
  readonly dtcs: readonly UnitDtcEntry[];
  /** Spanish text for a non-ok outcome. */
  readonly message?: string;
}

export const NOT_OFFERED_TEXT = 'La centralita no ofrece su memoria de averías';
export const TOO_LONG_TEXT = 'Respuesta demasiado larga para el adaptador';
export const UNREACHABLE_TEXT = 'El adaptador no puede dirigirse a esta centralita';
export const NO_ANSWER_TEXT = 'La centralita no ha respondido';
export const ERROR_TEXT = 'Respuesta no válida de la centralita';

const NOT_OFFERED_NRCS = new Set([0x11, 0x12, 0x31]);
const ALL_STATUS_BITS = 0xff;
const hex = (b: Buffer): string => b.toString('hex').toUpperCase();

/** Unit label: «Motor» for 7E0 (the screen's own word), the VAG/J1979 table name otherwise. */
export function unitLabel(ecu: string): string {
  return ecu.toUpperCase() === ENGINE_ECU_ADDRESS ? 'Motor' : ecuName(ecu);
}

function isNoAnswer(error: unknown): boolean {
  return error instanceof Error && /NO DATA|TIMEOUT|timed out/i.test(error.message);
}

async function readExtended(ports: UnitDtcPorts, ecu: string, dtc: UdsDtc): Promise<string | undefined> {
  try {
    const resp = await ports.request(ecu, Buffer.from([0x19, 0x06, ...dtc.bytes, ALL_STATUS_BITS]));
    return resp.length >= 2 && resp[0] === 0x59 && resp[1] === 0x06 ? hex(resp) : undefined;
  } catch (error) {
    if (error instanceof ConnectionError) throw error;
    logInfo('unit_dtc', 'extended data not read', { ecu, dtc: dtc.code, ...errorMeta(error) });
    return undefined;
  }
}

async function readOne(ports: UnitDtcPorts, ecu: string): Promise<UnitDtcResult> {
  const base = { ecu: ecu.toUpperCase(), unitName: unitLabel(ecu) };
  let resp: Buffer;
  try {
    resp = await ports.request(ecu, Buffer.from([0x19, 0x02, ALL_STATUS_BITS]));
  } catch (error) {
    if (error instanceof ConnectionError) throw error;
    if (error instanceof AdapterUnsupportedError) {
      // The connector raises it for a multi-frame answer without flow control, or for no receive filter at all.
      return /multi-frame/i.test(error.message)
        ? { ...base, outcome: 'too_long', dtcs: [], message: TOO_LONG_TEXT }
        : { ...base, outcome: 'unreachable', dtcs: [], message: UNREACHABLE_TEXT };
    }
    if (isNoAnswer(error)) return { ...base, outcome: 'no_answer', dtcs: [], message: NO_ANSWER_TEXT };
    logWarn('unit_dtc', 'fault memory not read', { ecu, ...errorMeta(error) });
    return { ...base, outcome: 'error', dtcs: [], message: ERROR_TEXT };
  }
  if (resp.length >= 3 && resp[0] === 0x7f && resp[1] === 0x19) {
    if (NOT_OFFERED_NRCS.has(resp[2])) return { ...base, outcome: 'not_offered', dtcs: [], message: NOT_OFFERED_TEXT };
    logWarn('unit_dtc', 'fault memory refused', { ecu, nrc: resp[2] });
    return { ...base, outcome: 'error', dtcs: [], message: ERROR_TEXT };
  }
  let list: readonly UdsDtc[];
  try {
    list = parseUdsDtcList(resp).dtcs;
  } catch (error) {
    if (!(error instanceof UdsDtcParseError)) throw error;
    logWarn('unit_dtc', 'fault memory answer unreadable', { ecu, answer: hex(resp) });
    return { ...base, outcome: 'error', dtcs: [], message: ERROR_TEXT };
  }
  const dtcs: UnitDtcEntry[] = [];
  for (const dtc of list) {
    if (!isActiveUdsDtc(dtc.status)) continue; // only «test not completed» bits: nothing to report
    const extendedHex = dtc.status.confirmed ? await readExtended(ports, ecu, dtc) : undefined;
    dtcs.push({ code: dtc.code, saeCode: dtc.sae.code, statusByte: dtc.statusByte, ...(extendedHex ? { extendedHex } : {}) });
  }
  return { ...base, outcome: 'ok', dtcs };
}

/**
 * Reads every unit in order (engine first when present). One unit's failure never stops the others;
 * only a link loss (ConnectionError) propagates.
 */
export async function readUnitDtcs(ports: UnitDtcPorts, units: readonly string[]): Promise<UnitDtcResult[]> {
  const results: UnitDtcResult[] = [];
  for (const ecu of units) results.push(await readOne(ports, ecu));
  logInfo('unit_dtc', 'fault memories read', { units: results.map((r) => `${r.ecu}:${r.outcome}:${r.dtcs.length}`) });
  return results;
}
