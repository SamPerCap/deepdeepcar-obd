import { TesterPresentEcuProbe } from './ecu_presence_probe';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';
import { TimeoutError } from '@/core/exceptions/timeout_error';
import { ConnectionError } from '@/core/exceptions/connection_error';
import type { IDeviceConnector } from '@/core/interfaces/device_connector';

function probeWith(send: IDeviceConnector['send']): { probe: TesterPresentEcuProbe; send: jest.Mock } {
  const mock = jest.fn(send);
  const connector: IDeviceConnector = { connect: jest.fn(), disconnect: jest.fn(), isConnected: () => true, send: mock };
  return { probe: new TesterPresentEcuProbe(connector), send: mock };
}

describe('TesterPresentEcuProbe (SPEC 0057)', () => {
  it('sends 3E 00 to the address; positive or negative UDS answer = present', async () => {
    const pos = probeWith(async () => Buffer.from([0x7e, 0x00]));
    await expect(pos.probe.isPresent('7E1')).resolves.toBe(true);
    expect(pos.send).toHaveBeenCalledWith(Buffer.from([0x3e, 0x00]), '7E1');
    await expect(probeWith(async () => Buffer.from([0x7f, 0x3e, 0x11])).probe.isPresent('7E2')).resolves.toBe(true);
  });
  it('NO DATA or timeout = absent; a link failure propagates', async () => {
    await expect(probeWith(async () => Promise.reject(new Elm327Error('ELM327: NO DATA'))).probe.isPresent('7E3')).resolves.toBe(false);
    await expect(probeWith(async () => Promise.reject(new TimeoutError(1000, 'x'))).probe.isPresent('7E3')).resolves.toBe(false);
    await expect(probeWith(async () => Promise.reject(new ConnectionError('gone'))).probe.isPresent('7E3')).rejects.toBeInstanceOf(ConnectionError);
  });
});
