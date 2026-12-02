/**
 * UDS (ISO 14229) wire-protocol constants. These are transport/infrastructure
 * detail used by the UDS handler; NRC → message mapping lives in
 * core/constants/uds_nrc.ts so domain exceptions can import it.
 */
export const UDS_SERVICE = {
  DIAGNOSTIC_SESSION_CONTROL: 0x10,
  READ_DATA_BY_IDENTIFIER: 0x22,
  TESTER_PRESENT: 0x3e,
  NEGATIVE_RESPONSE: 0x7f
} as const;

export const UDS_SESSION_SUBFUNCTION = {
  standard: 0x01,
  extended: 0x03
} as const;

export const UDS_POSITIVE_RESPONSE = {
  DIAGNOSTIC_SESSION_CONTROL: 0x50, // 0x10 + 0x40
  READ_DATA_BY_IDENTIFIER: 0x62, // 0x22 + 0x40
  TESTER_PRESENT: 0x7e // 0x3E + 0x40
} as const;
