import { ObdPidScanner } from '@/infrastructure/obd_pid_scanner';
import type { IDeviceConnector } from '@/core/interfaces/device_connector';

/** Regresión: en Hermes la respuesta del conector puede ser un Uint8Array sin métodos de Buffer. */
it('decodifica el bitmap de PIDs soportados aunque la respuesta no sea un Buffer', async () => {
  // 0x41 0x00 + BE32 0xBE1FA813 (bit 1 = PID 01, ..., último bit = PID 20 ausente).
  const send = jest.fn(async () => new Uint8Array([0x41, 0x00, 0xbe, 0x1f, 0xa8, 0x12]) as unknown as Buffer);
  const scanner = new ObdPidScanner({ send } as unknown as IDeviceConnector);
  const pids = await scanner.scanSupportedPids();
  const expected: number[] = [];
  const word = 0xbe1fa812;
  for (let k = 0; k < 32; k++) if ((word >>> (31 - k)) & 1) expected.push(1 + k);
  expect(pids).toEqual(expected);
  expect(pids).toContain(0x01);
  expect(send).toHaveBeenCalledTimes(1);
});
