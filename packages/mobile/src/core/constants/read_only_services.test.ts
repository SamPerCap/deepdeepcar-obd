import { assertReadOnlyRequest, ForbiddenRequestError, isReadOnlyRequest } from '@/core/constants/read_only_services';

describe('read-only whitelist (SPEC 0063 RF3)', () => {
  it.each([
    ['01 0C'],
    ['03'],
    ['06 00'],
    ['07'],
    ['09 02'],
    ['0A'],
    ['10 01'],
    ['10 03'],
    ['22 F1 90'],
    ['3E 00'],
    ['19 01 FF'],
    ['19 02 FF'],
    ['19 04 01 02 03 FF'],
    ['19 06 01 02 03 FF'],
    ['19 0A']
  ])('%s is allowed', (req) => {
    expect(isReadOnlyRequest(Buffer.from(req.replace(/ /g, ''), 'hex'))).toBe(true);
  });

  it.each([
    ['04', 'clear DTCs (OBD)'],
    ['14 FF FF FF', 'clear DTCs (UDS)'],
    ['19 05 00', 'other 0x19 sub-function'],
    ['19 03', 'other 0x19 sub-function'],
    ['10 02', 'programming session'],
    ['11 01', 'ECU reset'],
    ['27 01', 'security access'],
    ['2E F1 90 00', 'write DID'],
    ['2F 01 02 03', 'output test'],
    ['31 01 02 03', 'routine'],
    ['28 00', 'communication control'],
    ['85 02', 'DTC setting'],
    ['', 'empty']
  ])('%s (%s) throws', (req) => {
    expect(() => assertReadOnlyRequest(Buffer.from(req.replace(/ /g, ''), 'hex'))).toThrow(ForbiddenRequestError);
  });
});
