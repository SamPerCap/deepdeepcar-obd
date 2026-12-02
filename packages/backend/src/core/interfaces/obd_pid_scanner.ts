/**
 * Scans supported OBD-II Mode 01 PIDs over a device connector, following
 * the support-PID continuation blocks (0x00, 0x20, ...). Returns the sorted
 * list of supported PID numbers.
 */
export interface IObdPidScanner {
  scanSupportedPids(signal?: AbortSignal): Promise<number[]>;
}
