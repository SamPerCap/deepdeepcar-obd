/**
 * Literal UDS mock BLE responses (SPEC 0003 / design D2, D12).
 * Source of truth for DID <-> byte mapping: these buffers, not the SPEC's
 * "Notas Tecnicas" section (see design doc D2 for the resolved contradiction).
 */
export const UDS_RESPONSES = {
  OPEN_SESSION: Buffer.from([0x50, 0x03]),
  IDE00193_RESPONSE: Buffer.from([0x62, 0x00, 0x93, 0x18]),
  IDE00201_RESPONSE: Buffer.from([0x62, 0x00, 0x01, 0x32]),
  CLOSE_SESSION: Buffer.from([0x50, 0x01]),
  ERROR_OUT_OF_RANGE: Buffer.from([0x7f, 0x22, 0x31])
};
