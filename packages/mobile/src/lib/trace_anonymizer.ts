import { normalizeTxHex, type SessionTrace, type TraceFrame } from '@/core/value_objects/session_trace';

/**
 * Commands whose response identifies the car: VIN (OBD 09 02, UDS F190), ECU serial no. (UDS F18C,
 * SPEC 0054) and FAZIT id (UDS F17C, SPEC 0061; the app never sends it, masked in case a trace does).
 */
const VIN_REQUESTS: Readonly<Record<string, string>> = { '0902': '490201', '22F190': '62F190', '22F18C': '62F18C', '22F17C': '62F17C' };
const MASKED_VIN = 'X'.repeat(17);
const MAC_RE = /\b[0-9A-F]{2}(?::[0-9A-F]{2}){5}\b/gi;

function maskedVinResponse(prefix: string): string {
  const payload = prefix + Buffer.from(MASKED_VIN, 'ascii').toString('hex').toUpperCase();
  return Buffer.from(`${payload}\r\r>`, 'ascii').toString('hex');
}

/**
 * SPEC 0044 — anonymized copy for export: masked VIN (the whole response
 * is replaced by a synthetic single-frame one), no absolute `startedAt`
 * (only the relative `tMs` remain), no adapter name/MAC and
 * with MACs erased from the note. Does not mutate the input.
 */
export function anonymizeTrace(trace: SessionTrace): SessionTrace {
  let vinPrefix: string | null = null;
  const frames: TraceFrame[] = trace.frames.map((frame) => {
    if (frame.dir === 'tx') {
      vinPrefix = VIN_REQUESTS[normalizeTxHex(frame.hex)] ?? null;
      return { ...frame };
    }
    if (frame.dir === 'rx' && vinPrefix) {
      // SPEC 0054: only a POSITIVE response carries the datum; an NRC/NO DATA is kept as is.
      const body = Buffer.from(frame.hex, 'hex').toString('latin1').replace(/\s/g, '').toUpperCase();
      const masked = body.includes(vinPrefix) ? { ...frame, hex: maskedVinResponse(vinPrefix) } : { ...frame };
      vinPrefix = null;
      return masked;
    }
    return { ...frame };
  });
  return {
    header: { ...trace.header, startedAt: null, adapter: {}, note: trace.header.note.replace(MAC_RE, '[mac]') },
    frames
  };
}
