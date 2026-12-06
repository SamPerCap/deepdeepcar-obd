/**
 * Read-only guard (SPEC 0063 RF3; research note 2026-12-05 §3.4). Every request the app puts on the
 * bus is checked here BEFORE it reaches the adapter: a whitelist, so a new service has to be added on
 * purpose. Allowed:
 * - OBD modes 01, 02, 03, 06, 07, 09, 0A (never 04 = clear DTCs / reset monitors);
 * - UDS 0x10 DiagnosticSessionControl with sub-function 01 (default) or 03 (extended) only
 *   (02 = programming session is flashing territory);
 * - UDS 0x22 ReadDataByIdentifier and 0x3E TesterPresent;
 * - UDS 0x19 ReadDTCInformation with sub-functions 01, 02, 04, 06, 0A only.
 * Everything else (0x14 clear, 0x2E write, 0x2F output tests, 0x31 routines, 0x27 security access,
 * 0x11 reset, 0x28/0x85, 0x23/0x3D memory, 0x34-0x37 transfer, other 0x19 sub-functions…) throws.
 */
const OBD_MODES = new Set([0x01, 0x02, 0x03, 0x06, 0x07, 0x09, 0x0a]);
const SESSION_SUBFUNCTIONS = new Set([0x01, 0x03]);
export const READ_DTC_SUBFUNCTIONS: ReadonlySet<number> = new Set([0x01, 0x02, 0x04, 0x06, 0x0a]);

export class ForbiddenRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ForbiddenRequestError';
    Object.setPrototypeOf(this, ForbiddenRequestError.prototype);
  }
}

const hex2 = (n: number | undefined): string => (n ?? 0).toString(16).toUpperCase().padStart(2, '0');

/** True when `request` (UDS/OBD bytes, service first) is one the read-only app may send. */
export function isReadOnlyRequest(request: ArrayLike<number>): boolean {
  if (request.length === 0) return false;
  const service = request[0];
  if (OBD_MODES.has(service) || service === 0x22 || service === 0x3e) return true;
  if (service === 0x10) return SESSION_SUBFUNCTIONS.has(request[1]);
  if (service === 0x19) return READ_DTC_SUBFUNCTIONS.has(request[1]);
  return false;
}

/** @throws ForbiddenRequestError for anything outside the whitelist (nothing is sent). */
export function assertReadOnlyRequest(request: ArrayLike<number>): void {
  if (!isReadOnlyRequest(request)) {
    throw new ForbiddenRequestError(`Request ${hex2(request[0])} ${hex2(request[1])} is not allowed: the app is read-only.`);
  }
}
