import { normalizeTxHex, type SessionTrace, type TraceFrame } from '@/core/value_objects/session_trace';

/** Comandos cuya respuesta identifica el coche: VIN (OBD 09 02, UDS F190) y nº de serie ECU (UDS F18C, SPEC 0054). */
const VIN_REQUESTS: Readonly<Record<string, string>> = { '0902': '490201', '22F190': '62F190', '22F18C': '62F18C' };
const MASKED_VIN = 'X'.repeat(17);
const MAC_RE = /\b[0-9A-F]{2}(?::[0-9A-F]{2}){5}\b/gi;

function maskedVinResponse(prefix: string): string {
  const payload = prefix + Buffer.from(MASKED_VIN, 'ascii').toString('hex').toUpperCase();
  return Buffer.from(`${payload}\r\r>`, 'ascii').toString('hex');
}

/**
 * SPEC 0044 — copia anonimizada para exportar: VIN enmascarado (la respuesta
 * entera se sustituye por una sintética de un solo frame), sin `startedAt`
 * absoluto (solo quedan los `tMs` relativos), sin nombre/MAC del adaptador y
 * con MACs borradas de la nota. No muta la entrada.
 */
export function anonymizeTrace(trace: SessionTrace): SessionTrace {
  let vinPrefix: string | null = null;
  const frames: TraceFrame[] = trace.frames.map((frame) => {
    if (frame.dir === 'tx') {
      vinPrefix = VIN_REQUESTS[normalizeTxHex(frame.hex)] ?? null;
      return { ...frame };
    }
    if (frame.dir === 'rx' && vinPrefix) {
      // SPEC 0054: solo una respuesta POSITIVA lleva el dato; un NRC/NO DATA se conserva tal cual.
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
