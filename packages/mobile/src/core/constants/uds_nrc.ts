/**
 * UDS Negative Response Codes (NRC) → human-readable messages (BR5 / CA4).
 * Lives in core (not infrastructure) so domain exceptions can import it
 * without a core→infrastructure dependency (Clean Architecture).
 */
export const UDS_NRC_MESSAGES: Readonly<Record<number, string>> = {
  0x01: 'Sub-function not supported',
  0x11: 'Service Not Supported',
  0x12: 'Sub-function Not Supported',
  0x13: 'Incorrect Message Length Or Invalid Format',
  0x22: 'Conditions Not Correct',
  0x31: 'Request Out Of Range',
  0x33: 'Security Access Denied',
  0x78: 'Response Pending',
  0x7e: 'Sub-function Not Supported In Active Session',
  0x7f: 'Service Not Supported In Active Session'
} as const;

export function nrcMessage(errorCode: number): string {
  return (
    UDS_NRC_MESSAGES[errorCode] ??
    `Unknown UDS error code 0x${errorCode.toString(16).toUpperCase().padStart(2, '0')}`
  );
}
