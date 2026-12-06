import {
  isMonitorBitmapMid,
  MonitorParseError,
  parseMonitorBitmap,
  parseMonitorResults,
  type MonitorTest
} from '@/core/value_objects/monitor_results';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { errorMeta } from '@/lib/error_meta';
import { logInfo, logWarn } from '@/lib/logger';

/**
 * SPEC 0063 RF5 — engine self-test results (OBD mode 06). `06 00`, then the next bitmap (20, 40 …)
 * while the last bit of the previous one says it exists, then `06 <MID>` for each supported test MID.
 */
export interface MonitorPorts {
  /** The ENGINE's answer to a functional mode 06 request; a negative one comes back as `7F 06 nrc`. Its own mutex op. */
  request(data: Buffer): Promise<Buffer>;
}

async function ask(ports: MonitorPorts, mid: number): Promise<Buffer | null> {
  try {
    const resp = await ports.request(Buffer.from([0x06, mid]));
    return resp.length > 0 && resp[0] === 0x46 ? resp : null;
  } catch (error) {
    if (error instanceof ConnectionError) throw error;
    logInfo('monitor_results', 'mode 06 request not answered', { mid, ...errorMeta(error) });
    return null;
  }
}

/** Supported test MIDs; null when `06 00` gets no positive answer (the car does not offer mode 06). */
async function supportedMids(ports: MonitorPorts): Promise<number[] | null> {
  const mids: number[] = [];
  for (let base = 0x00; base <= 0xe0; base += 0x20) {
    const resp = await ask(ports, base);
    if (!resp) return base === 0x00 ? null : mids;
    let marked: number[];
    try {
      marked = parseMonitorBitmap(resp, base);
    } catch (error) {
      if (!(error instanceof MonitorParseError)) throw error;
      logWarn('monitor_results', 'mode 06 bitmap unreadable', { base, ...errorMeta(error) });
      return base === 0x00 ? null : mids;
    }
    mids.push(...marked.filter((m) => !isMonitorBitmapMid(m)));
    if (!marked.includes(base + 0x20)) break;
  }
  return mids;
}

/**
 * Every test result the engine reports, in MID order; null when mode 06 is not offered (the
 * section is then hidden). A MID whose answer is missing or unreadable is skipped, not guessed.
 */
export async function readMonitorResults(ports: MonitorPorts): Promise<MonitorTest[] | null> {
  const mids = await supportedMids(ports);
  if (mids === null) return null;
  const tests: MonitorTest[] = [];
  for (const mid of mids) {
    const resp = await ask(ports, mid);
    if (!resp) continue;
    try {
      tests.push(...parseMonitorResults(resp).filter((t) => t.mid === mid));
    } catch (error) {
      if (!(error instanceof MonitorParseError)) throw error;
      logWarn('monitor_results', 'mode 06 result unreadable', { mid, ...errorMeta(error) });
    }
  }
  logInfo('monitor_results', 'mode 06 read', { mids: mids.length, tests: tests.length, failed: tests.filter((t) => !t.pass).length });
  return tests;
}
