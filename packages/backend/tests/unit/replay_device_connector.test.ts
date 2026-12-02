import { ReplayDeviceConnector } from '@/infrastructure/replay_device_connector';

/**
 * Unit tests for the scripted ReplayDeviceConnector (SPEC 0010). Verifies each
 * request type maps to the exact raw UDS response the UDSHandler expects, and
 * that unknown requests degrade to a negative response (never throw).
 */
describe('ReplayDeviceConnector (SPEC 0010)', () => {
  let connector: ReplayDeviceConnector;

  beforeEach(() => {
    connector = new ReplayDeviceConnector();
  });

  it('answers DiagnosticSessionControl (10 03) with a positive 50 03', async () => {
    const res = await connector.send(Buffer.from([0x10, 0x03]));
    expect(res.equals(Buffer.from([0x50, 0x03]))).toBe(true);
  });

  it('answers close session (10 01) with 50 01', async () => {
    const res = await connector.send(Buffer.from([0x10, 0x01]));
    expect(res.equals(Buffer.from([0x50, 0x01]))).toBe(true);
  });

  it('answers ReadDataByIdentifier for a seeded DID, echoing its bytes + data', async () => {
    const res = await connector.send(Buffer.from([0x22, 0x00, 0x93]));
    expect(res.equals(Buffer.from([0x62, 0x00, 0x93, 0x18]))).toBe(true);
  });

  it('answers the second seeded DID (IDE00201) with its data', async () => {
    const res = await connector.send(Buffer.from([0x22, 0x00, 0x01]));
    expect(res.equals(Buffer.from([0x62, 0x00, 0x01, 0x96]))).toBe(true);
  });

  it('returns a negative response (7F 22 31) for an unseeded DID, without throwing', async () => {
    const res = await connector.send(Buffer.from([0x22, 0xff, 0xff]));
    expect(res.equals(Buffer.from([0x7f, 0x22, 0x31]))).toBe(true);
  });

  it('honours a negativeNrc script entry', async () => {
    const seed = new Map([['0093', { data: [], negativeNrc: 0x31 }]]);
    const res = await new ReplayDeviceConnector(seed).send(Buffer.from([0x22, 0x00, 0x93]));
    expect(res.equals(Buffer.from([0x7f, 0x22, 0x31]))).toBe(true);
  });

  it('tracks connection state via connect/disconnect', async () => {
    expect(connector.isConnected()).toBe(false);
    await connector.connect('any');
    expect(connector.isConnected()).toBe(true);
    await connector.disconnect();
    expect(connector.isConnected()).toBe(false);
  });
});
