import { DiscoveredCode } from '@/core/value_objects/discovered_code';

export interface DidScanProgress {
  scanned: number;
  total: number;
  found: number;
}

export interface DidScanOptions {
  delayMs: number;
  ecuAddress?: string; // default '7E0'
  signal?: AbortSignal;
  onProgress?: (p: DidScanProgress) => void;
}

/**
 * Sequentially probes a numeric DID range (one request in flight) and
 * classifies each outcome into a DiscoveredCode. Respects pacing (delayMs)
 * and cooperative abort (returns codes-so-far, never throws on abort).
 */
export interface IUdsDidScanner {
  scanRange(start: number, end: number, opts: DidScanOptions): Promise<DiscoveredCode[]>;
}
