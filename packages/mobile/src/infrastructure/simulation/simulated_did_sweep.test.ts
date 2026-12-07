/** SPEC 0065 AC6 — exploratory DID sweep end to end on SIM:vag_gateway (real connector, real mutex). */
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn(),
  logDecision: jest.fn(),
  logZodError: jest.fn()
}));
jest.mock('@/services/log_repository', () => ({ insertLog: jest.fn(async () => undefined) }));

import { Elm327DeviceConnector } from '@/infrastructure/ble/elm327_device_connector';
import { UDSHandler } from '@/infrastructure/uds_handler';
import { MapDidCodec, defaultDidMap } from '@/infrastructure/did_codec';
import type { VgateStack } from '@/infrastructure/ble/vgate_stack';
import { disposeEcuSessions } from '@/services/ecu_sessions';
import { sweepPorts } from '@/services/did_sweep_runner';
import { runDidSweep, type SweepProgressEvent } from '@/application/services/did_sweep_service';
import { planSweep } from '@/application/services/did_sweep_plan';
import { bytesToHex, type SweepChunkRecord } from '@/application/services/did_sweep_record';
import { SimulatedEcuPipe, SIM_SWEEP_ENGINE_DIDS, SIM_UNIT_DIDS } from './simulated_ecu_pipe';

const RANGES = {
  '7E0': [
    { start: 0x0000, end: 0x01ff },
    { start: 0x1100, end: 0x11ff }
  ],
  '714': [{ start: 0x2200, end: 0x22ff }]
};
const OPTS = { vehicleId: 'sim', delayMs: 0, backoffMs: 0 };

async function connect(options: ConstructorParameters<typeof SimulatedEcuPipe>[1] = {}): Promise<{ pipe: SimulatedEcuPipe; stack: VgateStack }> {
  const pipe = new SimulatedEcuPipe('vag_gateway', { latencyMs: 0, ...options });
  const connector = new Elm327DeviceConnector(pipe);
  await connector.connect('SIM:vag_gateway');
  return { pipe, stack: { connector, handler: new UDSHandler(connector, new MapDidCodec(defaultDidMap())) } };
}

describe('SPEC 0065 AC6 — sweep on SIM:vag_gateway', () => {
  let stack: VgateStack;
  let pipe: SimulatedEcuPipe;
  afterEach(() => disposeEcuSessions(stack));

  it('finds 00FF, the multi-frame 1146, 1150 after 10 03 and 2203@714, with per-unit progress', async () => {
    ({ pipe, stack } = await connect());
    const records: SweepChunkRecord[] = [];
    const events: SweepProgressEvent[] = [];
    pipe.requests.length = 0;
    const result = await runDidSweep(
      sweepPorts(stack, async (r) => void records.push(r)),
      planSweep(['7E0', '714'], RANGES, []),
      { ...OPTS, onProgress: (e) => events.push(e) }
    );
    const hits = Object.fromEntries(records.flatMap((r) => r.hits.map((h) => [`${h.did}@${h.ecu}`, h])));
    expect(Object.keys(hits).sort()).toEqual(['0010@7E0', '00FF@7E0', '1146@7E0', '1150@7E0', '11BD@7E0', '2203@714']); // 0010 also unlocks in 10 03, 11BD is a SPEC 0059 OBDb DID
    expect(hits['00FF@7E0']).toMatchObject({ bytesHex: bytesToHex([...SIM_SWEEP_ENGINE_DIDS[0x00ff]]), length: 11, session: '01' });
    expect(hits['1146@7E0']).toMatchObject({ bytesHex: bytesToHex([...SIM_SWEEP_ENGINE_DIDS[0x1146]]), length: 12 });
    expect(hits['1150@7E0'].session).toBe('03');
    expect(hits['2203@714']).toMatchObject({ bytesHex: bytesToHex([...SIM_UNIT_DIDS['714'][0x2203]]), session: '01' });
    expect(result).toMatchObject({ cancelled: false, hits: 6, skippedUnits: [] });

    const last = (ecu: string) => [...events].reverse().find((e) => e.ecu === ecu);
    expect(last('7E0')).toMatchObject({ done: 0x300, total: 0x300, hits: 5 });
    expect(last('714')).toMatchObject({ done: 0x100, total: 0x100, hits: 1 });

    // Read-only on the wire: every non-AT command is 22, 3E or 10 03.
    const services = new Set(pipe.requests.filter((c) => !c.startsWith('AT')).map((c) => c.slice(0, 2)));
    expect([...services].every((s) => ['22', '3E', '10'].includes(s))).toBe(true);
    expect(pipe.requests.filter((c) => c.startsWith('10'))).toEqual(['1003']);
  });

  it('busyEvery: NRC 0x21 answers are retried once and nothing is lost', async () => {
    ({ pipe, stack } = await connect({ busyEvery: 7 }));
    const records: SweepChunkRecord[] = [];
    await runDidSweep(sweepPorts(stack, async (r) => void records.push(r)), planSweep(['714'], { '714': RANGES['714'] }, []), OPTS);
    expect(records.flatMap((r) => r.hits.map((h) => h.did))).toEqual(['2203']);
    expect(records.reduce((n, r) => n + r.stats.errors, 0)).toBe(0);
    expect(records[0].stats.n).toBe(256);
  });
});
