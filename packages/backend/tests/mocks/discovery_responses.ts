/**
 * Mock responses for SPEC 0017 (Diagnostic Code Discovery).
 *
 * Two distinct wire shapes are involved:
 *  - PID scanner (`ObdPidScanner`) talks to `IDeviceConnector.send()` directly
 *    (Mode 01, raw bus frames) -> the RAW buffers below (with SID+echo bytes)
 *    are what its mock connector should resolve.
 *  - DID scanner (`UdsDidScanner`) talks to `IProtocolHandler.readDataByIdentifier()`,
 *    which already strips the echo (`62 hi lo`) and resolves with PAYLOAD ONLY, or
 *    throws `UDSNegativeResponseError`/`TimeoutError`. The raw DID buffers below are
 *    kept for documentation/reference; the DID scanner's own tests mock
 *    `readDataByIdentifier` to resolve/reject directly (see design doc S4).
 */

// ── PID scanner (Mode 01) raw connector responses ──────────────────────────

/** `01 00` -> `41 00 BE 1F A8 13` (design doc S5/CA1). Continuation bit for PID 0x20 is SET. */
export const PID_SUPPORT_00 = Buffer.from([0x41, 0x00, 0xbe, 0x1f, 0xa8, 0x13]);

/** `01 20` -> terminating block: continuation bit for PID 0x40 is CLEAR, so the scan stops. */
export const PID_SUPPORT_20 = Buffer.from([0x41, 0x20, 0x00, 0x00, 0x00, 0x00]);

/** All-1s block: every PID in the range base+1..base+0x20 is supported (incl. continuation). */
export const PID_SUPPORT_ALL_SET = Buffer.from([0x41, 0x00, 0xff, 0xff, 0xff, 0xff]);

/** All-0s block: nothing supported, continuation bit clear -> scan stops immediately. */
export const PID_SUPPORT_ALL_CLEAR = Buffer.from([0x41, 0x00, 0x00, 0x00, 0x00, 0x00]);

/** Malformed Mode 01 response (wrong echo) used to assert ProtocolError. */
export const PID_SUPPORT_WRONG_ECHO = Buffer.from([0x41, 0x99, 0x00, 0x00, 0x00, 0x00]);

/** Too-short Mode 01 response (missing bitmask bytes) used to assert ProtocolError. */
export const PID_SUPPORT_TOO_SHORT = Buffer.from([0x41, 0x00, 0x00]);

// ── DID scanner (UDS 0x22) raw wire buffers (reference / documentation) ────

/** `22 00 93` -> `62 00 93 18` (design doc CA2). Payload after echo-strip: `[0x18]`. */
export const DID_SUPPORTED_RAW = Buffer.from([0x62, 0x00, 0x93, 0x18]);

/** Payload-only form the handler resolves with (echo already stripped). */
export const DID_SUPPORTED_PAYLOAD = Buffer.from([0x18]);

/** `7F 22 31` -> requestOutOfRange (design doc CA3 -> NOT_SUPPORTED). */
export const DID_OUT_OF_RANGE = Buffer.from([0x7f, 0x22, 0x31]);

/** `7F 22 33` -> securityAccessDenied (design doc CA4 -> LOCKED, nrc:0x33). */
export const DID_LOCKED = Buffer.from([0x7f, 0x22, 0x33]);

/** `7F 22 10` -> generalReject-style NRC, any code other than 0x31/0x33 (-> NEGATIVE). */
export const DID_OTHER_NEGATIVE = Buffer.from([0x7f, 0x22, 0x10]);

export const DID_SUPPORTED = Buffer.from([0x62, 0x00, 0x93, 0x18]);
