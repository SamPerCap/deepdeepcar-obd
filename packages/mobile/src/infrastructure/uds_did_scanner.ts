import { IDeviceConnector } from '@/core/interfaces/device_connector';
import {
  DidScanOptions,
  DidScanProgress,
  IUdsDidScanner
} from '@/core/interfaces/uds_did_scanner';
import { DiscoveredCode } from '@/core/value_objects/discovered_code';
import { UDSNegativeResponseError } from '@/core/exceptions/uds_error';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import { buildUdsReadRequest, parseUdsReadResponse } from '@/infrastructure/raw_read_codec';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';

const DEFAULT_ECU_ADDRESS = '7E0';
const NRC_REQUEST_OUT_OF_RANGE = 0x31;
const NRC_SECURITY_ACCESS_DENIED = 0x33;

/**
 * Sequentially probes a numeric DID range against the raw device connector
 * (one request in flight — BR1). Each numeric DID `n` is read raw by sending
 * a `22 hi lo` UDS request via `connector.send()` (same pattern as
 * ObdPidScanner), bypassing the semantic MapDidCodec entirely; the resulting
 * id is the 4-hex uppercase form ('0093').
 *
 * Error taxonomy (§1): `7F 22 xx` → UDSNegativeResponseError → classified by
 * NRC; a timeout or an Elm327Error (NO DATA / no response from ECU, i.e. an
 * unsupported DID on real hardware) → INCONCLUSIVE, so the sweep never aborts
 * (CA5). A malformed positive echo (ProtocolError from parseUdsReadResponse)
 * is a protocol desync (SPEC 0037 territory) and propagates unchanged.
 */
export class UdsDidScanner implements IUdsDidScanner {
  constructor(private readonly connector: IDeviceConnector) {}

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
    const hi = (n >> 8) & 0xff;
    const lo = n & 0xff;
    try {
      const resp = await this.connector.send(buildUdsReadRequest(hi, lo));
      const data = parseUdsReadResponse(resp, hi, lo);
      return DiscoveredCode.create({
        kind: 'DID',
        id: hex4,
        ecuAddress: ecu,
        status: 'SUPPORTED',
        payloadLength: data.length,
        sampleBytes: [...data]
      });
    } catch (e) {
      if (e instanceof UDSNegativeResponseError) return this.classifyNrc(hex4, ecu, e.errorCode);
      if (e instanceof TimeoutError || e instanceof Elm327Error) {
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
