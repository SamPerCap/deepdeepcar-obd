import type { ObdRequester } from '@/application/services/dtc_service';

/** VIN via mode 09 PID 02 (multi-frame). null if not provided. Only shown on screen; logs mask it. */
export async function readVin(requester: ObdRequester): Promise<string | null> {
  try {
    const responses = (await requester.sendAll(Buffer.from([0x09, 0x02]))).filter((r) => r[0] === 0x49 && r[1] === 0x02);
    if (responses.length === 0) return null;
    // CAN: one multi-frame message. Non-CAN: several `49 02 0N` lines + 4 bytes, in N order.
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
