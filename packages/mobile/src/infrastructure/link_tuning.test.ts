/** SPEC 0070 RF3/AC2 — link tuning probe over the simulator (full adapter, legacy clone, no physical OBD, ECU off). */
const mockLogDecision = jest.fn();
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn(),
  logDecision: (...a: unknown[]) => mockLogDecision(...a),
  logZodError: jest.fn()
}));

import { Elm327DeviceConnector } from '@/infrastructure/ble/elm327_device_connector';
import { SimulatedEcuPipe, type SimulatedEcuOptions } from '@/infrastructure/simulation/simulated_ecu_pipe';
import type { ScenarioId } from '@/infrastructure/simulation/vehicle_model';
import { ConnectionError } from '@/core/exceptions/connection_error';
import { engineAnswer, probeLinkTuning, type ProbeSend } from './link_tuning';

async function probeWith(scenario: ScenarioId, options: SimulatedEcuOptions = {}) {
  const pipe = new SimulatedEcuPipe(scenario, { now: () => 1_000_000, latencyMs: 0, ...options });
  const connector = new Elm327DeviceConnector(pipe);
  await connector.connect('SIM:' + scenario);
  const before = pipe.requests.length;
  const result = await probeLinkTuning((data, opts) => connector.sendAllEcu(data, undefined, opts));
  return { result, sent: pipe.requests.slice(before) };
}

const decisions = (): Record<string, unknown> =>
  Object.fromEntries(mockLogDecision.mock.calls.map(([, d]: [string, { rule: string; result: string }]) => [d.rule, d.result]));

beforeEach(() => mockLogDecision.mockReset());

describe('probeLinkTuning', () => {
  it('a full adapter: physical mode 01, count hint and multi-PID on (multi-DID left to its first packed request)', async () => {
    const { result, sent } = await probeWith('healthy');
    expect(result).toEqual({ physicalObd: true, countHint: true, multiPid: true, multiDid: null });
    // physical on 7E0 (connect already left ATSH7E0: no header switch), then the hint; the multi-PID probe
    // pairs 00 with rpm (0C) and hints the frames of `41 00 xxxxxxxx 0C xxxx` (9 bytes = 2 frames).
    expect(sent).toEqual(['0100', '01001', '01000C2']);
    expect(decisions()).toMatchObject({ physical_obd: 'on', count_hint: 'on', multi_pid: 'on' });
  });

  it('a legacy clone: physical works, the hint is rejected, multi-PID answers only the first PID', async () => {
    const { result } = await probeWith('healthy', { legacyClone: true });
    expect(result).toEqual({ physicalObd: true, countHint: false, multiPid: false, multiDid: null });
    expect(decisions()).toMatchObject({ physical_obd: 'on', count_hint: 'off', multi_pid: 'off' });
  });

  it('an engine that ignores mode 01 on 7E0: no physical, so no hint (a hint on 7DF could return the gearbox); multi-PID on 7DF', async () => {
    const { result, sent } = await probeWith('multi_ecu', { noPhysicalObd: true });
    expect(result).toEqual({ physicalObd: false, countHint: false, multiPid: true, multiDid: null });
    expect(sent.some((c) => /^0100[0-9A-F]$/.test(c))).toBe(false);
    expect(sent[sent.length - 1]).toBe('01000C'); // functional, no hint
  });

  it('inconclusive when the engine does not answer 01 00 (ignition off): nothing decided', async () => {
    const { result, sent } = await probeWith('ignition_off');
    expect(result).toBeNull();
    expect(sent).toEqual(['0100', 'ATSH7DF', '0100']); // physical, then the functional baseline
    expect(decisions()).toMatchObject({ probe_baseline: 'inconclusive' });
  });

  it('an adapter that forwards the count digit as a data byte (01 00 01) does not pass the hint probe', async () => {
    const bitmap = [0x18, 0x18, 0x00, 0x01];
    const send: ProbeSend = async (data, opts) => {
      const asked = opts.responses !== undefined ? [...data, opts.responses] : [...data];
      // the ECU answers every asked PID: 00 → bitmap, 01 → monitor status, 0C → rpm
      const reply = [0x41, ...asked.slice(1).flatMap((pid) => (pid === 0x00 ? [0x00, ...bitmap] : pid === 0x01 ? [0x01, 0, 7, 0, 0] : [pid, 0x1a, 0xf8]))];
      return [{ ecu: '7E8', data: Buffer.from(reply) }];
    };
    const result = await probeLinkTuning(send);
    expect(result?.physicalObd).toBe(true);
    expect(result?.countHint).toBe(false);
  });

  it('a link loss propagates instead of being taken as «not supported»', async () => {
    const send: ProbeSend = async () => {
      throw new ConnectionError('link lost');
    };
    await expect(probeLinkTuning(send)).rejects.toBeInstanceOf(ConnectionError);
  });
});

describe('engineAnswer', () => {
  it('picks 7E8 among several ECUs, the first without headers, null when only others answered', () => {
    const a = Buffer.from([0x41, 0x0d, 0x10]);
    const b = Buffer.from([0x41, 0x0d, 0x20]);
    expect(engineAnswer([{ ecu: '7E9', data: a }, { ecu: '7E8', data: b }])).toBe(b);
    expect(engineAnswer([{ ecu: null, data: a }])).toBe(a);
    expect(engineAnswer([{ ecu: '7E9', data: a }])).toBeNull();
    expect(engineAnswer([])).toBeNull();
  });
});
