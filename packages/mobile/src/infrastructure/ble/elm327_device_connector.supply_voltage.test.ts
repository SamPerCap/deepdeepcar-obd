jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logDecision: jest.fn(), logZodError: jest.fn() }));
import type { BleBytePipe } from '@/core/interfaces/ble_byte_pipe';
import { SimulatedEcuPipe } from '@/infrastructure/simulation/simulated_ecu_pipe';
import { Elm327DeviceConnector } from './elm327_device_connector';

/** SPEC 0087 RF6 — AT RV. */
async function connected(reply: string) {
  const sent: string[] = [];
  const pipe = {
    open: async () => undefined,
    close: async () => undefined,
    drain: async () => undefined,
    writeAndRead: async (b: Buffer) => {
      const cmd = b.toString('ascii').trim();
      sent.push(cmd);
      return Buffer.from(cmd === 'ATRV' ? reply : 'OK\r\r>', 'ascii');
    }
  } as unknown as BleBytePipe;
  const connector = new Elm327DeviceConnector(pipe);
  await connector.connect('02:00:00:00:00:01');
  sent.length = 0;
  return { connector, sent };
}

describe('readSupplyVoltage', () => {
  it.each([['12.4V\r\r>', 12.4], ['9.8V\r\r>', 9.8], ['14.35 V\r>', 14.35]])('reads %j', async (reply, volts) => {
    const { connector, sent } = await connected(reply);
    expect(await connector.readSupplyVoltage()).toBe(volts);
    expect(sent).toEqual(['ATRV']); // no header change, nothing on the bus
  });

  it.each([['?\r\r>', /\(\?\)/], ['LV RESET\r\r>', /LV RESET/], ['ELM327 v1.5\r\r>', /adapter reset/], ['ATRV\r9.8V\r\r>', /adapter reset/], ['OK\r\r>', /not a voltage/], ['410C0BB8\r>', /not a voltage/]])('rejects %j without a retry', async (reply, message) => {
    const { connector, sent } = await connected(reply);
    await expect(connector.readSupplyVoltage()).rejects.toThrow(message);
    expect(sent).toHaveLength(1);
  });

  it('against the app simulator, between ECU reads', async () => {
    const connector = new Elm327DeviceConnector(new SimulatedEcuPipe('healthy', { latencyMs: 0 }));
    await connector.connect('sim');
    const [before] = await connector.sendAll(Buffer.from([0x01, 0x0c]));
    const volts = await connector.readSupplyVoltage();
    const [after] = await connector.sendAll(Buffer.from([0x01, 0x0c]));
    expect(volts).toBeGreaterThan(11);
    expect(volts).toBeLessThan(16);
    expect([before[1], after[1]]).toEqual([0x0c, 0x0c]);
    await connector.disconnect();
  });

  it('needs a connection', async () => {
    await expect(new Elm327DeviceConnector({} as BleBytePipe).readSupplyVoltage()).rejects.toThrow('before connect');
  });
});
