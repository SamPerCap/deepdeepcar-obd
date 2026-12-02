import { inject, injectable } from 'inversify';
import { IProtocolHandler } from '@/core/interfaces/protocol_handler';
import {
  DidScanOptions,
  DidScanProgress,
  IUdsDidScanner
} from '@/core/interfaces/uds_did_scanner';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import { TYPES } from '@/di_types';

const DEFAULT_ECU_ADDRESS = '7E0';
const NRC_REQUEST_OUT_OF_RANGE = 0x31;
const NRC_SECURITY_ACCESS_DENIED = 0x33;

/**
 * Sequentially probes a numeric DID range against IProtocolHandler
 * (one request in flight — BR1). Each numeric DID `n` is formatted as an
 * IDE-prefixed 4-hex-uppercase string (`IDE0093`) so the unmodified
 * `readDataByIdentifier(string)` accepts it; the resulting id is the 4-hex
 * form without prefix ('0093').
 *
 * Real-hardware gap (deferred to RF-HW): the injected MapDidCodec only maps
 * a couple of DIDs, so on real hardware `readDataByIdentifier('IDE0091')`
 * for an unmapped DID throws UnknownDidError before reaching the bus.
 * Range-scanning arbitrary numeric DIDs on real HW therefore needs a
 * numeric-passthrough codec / raw-read capability — out of scope here. In
 * the deterministic core the handler is mocked. UnknownDidError (and other
 * setup errors) are NOT classified here; they propagate.
 */
@injectable()
export class UdsDidScanner implements IUdsDidScanner {
  constructor(@inject(TYPES.ProtocolHandler) private readonly protocol: IProtocolHandler) {}

  async scanRange(start: number, end: number, opts: DidScanOptions): Promise<DiscoveredCode[]> {
    const codes: DiscoveredCode[] = [];
    const ecu = opts.ecuAddress ?? DEFAULT_ECU_ADDRESS;
    const total = end - start + 1;
    let found = 0;
    for (let n = start; n <= end; n++) {
      if (opts.signal?.aborted) break;
      const code = await this.probe(n, ecu);
      codes.push(code);
      if (code.status === 'SUPPORTED') found++;
      this.emitProgress(opts.onProgress, { scanned: n - start + 1, total, found });
      if (n < end && !opts.signal?.aborted) await sleep(opts.delayMs);
    }
    return codes;
  }

  private async probe(n: number, ecu: string): Promise<DiscoveredCode> {
    const hex4 = n.toString(16).toUpperCase().padStart(4, '0');
    try {
      const buf = await this.protocol.readDataByIdentifier(`IDE${hex4}`);
      return DiscoveredCode.create({
        kind: 'DID',
        id: hex4,
        ecuAddress: ecu,
        status: 'SUPPORTED',
        payloadLength: buf.length,
        sampleBytes: [...buf]
      });
    } catch (e) {
      if (e instanceof UDSNegativeResponseError) return this.classifyNrc(hex4, ecu, e.errorCode);
      if (e instanceof TimeoutError) {
        return DiscoveredCode.create({ kind: 'DID', id: hex4, ecuAddress: ecu, status: 'INCONCLUSIVE' });
      }
      throw e;
    }
  }

  private classifyNrc(hex4: string, ecu: string, errorCode: number): DiscoveredCode {
    if (errorCode === NRC_REQUEST_OUT_OF_RANGE) {
      return DiscoveredCode.create({ kind: 'DID', id: hex4, ecuAddress: ecu, status: 'NOT_SUPPORTED' });
    }
    if (errorCode === NRC_SECURITY_ACCESS_DENIED) {
      return DiscoveredCode.create({
        kind: 'DID',
        id: hex4,
        ecuAddress: ecu,
        status: 'LOCKED',
        nrc: NRC_SECURITY_ACCESS_DENIED
      });
    }
    return DiscoveredCode.create({ kind: 'DID', id: hex4, ecuAddress: ecu, status: 'NEGATIVE', nrc: errorCode });
  }

  private emitProgress(onProgress: DidScanOptions['onProgress'], p: DidScanProgress): void {
    if (onProgress) onProgress(p);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
