/** Audit P1-1 + P1-6 - simulator with two ECUs (7E8 engine, 7E9 gearbox) and fuel cut. */
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn(),
  logDecision: jest.fn(),
  logZodError: jest.fn()
}));

import { Elm327DeviceConnector, DEFAULT_ELM327_OPTIONS } from '@/infrastructure/ble/elm327_device_connector';
import { readDtcReport } from '@/application/services/dtc_service';
import { readSupportedPids } from '@/application/services/trip_service';
import { SimulatedEcuPipe } from './simulated_ecu_pipe';
import { CRANK_END_S, PARKED_IDLE_S, FUEL_CUT, SCENARIOS, vehicleStateAt, type ScenarioId } from './vehicle_model';

async function connect(scenario: ScenarioId, options = DEFAULT_ELM327_OPTIONS) {
  let t = 1_000_000;
  const pipe = new SimulatedEcuPipe(scenario, { now: () => t, latencyMs: 0 });
  const connector = new Elm327DeviceConnector(pipe, options);
  await connector.connect('SIM:' + scenario);
  return { connector, pipe, advance: (ms: number) => void (t += ms) };
}

describe('simulador multi-ECU (P1-1)', () => {
  it('in broadcast the engine and gearbox answer, each with its CAN-ID', async () => {
    const { connector, pipe } = await connect('multi_ecu');
    const out = await connector.sendAllEcu(Buffer.from([0x01, 0x00]));
    expect(out.map((m) => m.ecu)).toEqual(['7E8', '7E9']);
    expect(pipe.requests).toContain('ATSH7DF');
  });

  it('the gearbox DTCs appear labelled with their ECU; the engine stays clean', async () => {
    const { connector } = await connect('multi_ecu');
    const report = await readDtcReport(connector);
    expect(report.dtcs.map((d) => [d.code, d.ecu, d.status])).toEqual(
      SCENARIOS.multi_ecu.tcmStoredDtcs.map((code) => [code, '7E9', 'stored'])
    );
  });

  it('supported PIDs come from the engine (7E8), not the gearbox', async () => {
    const { connector } = await connect('multi_ecu');
    const supported = await readSupportedPids(connector);
    expect(supported.has(0x0c)).toBe(true);
  });

  it('with ATH0 (adapter without headers) both responses are also read, without CAN-ID', async () => {
    const { connector } = await connect('multi_ecu', {
      ...DEFAULT_ELM327_OPTIONS,
      initSequence: DEFAULT_ELM327_OPTIONS.initSequence.map((c) => (c === 'ATH1' ? 'ATH0' : c))
    });
    const out = await connector.sendAllEcu(Buffer.from([0x03]));
    expect(out).toHaveLength(2);
    expect(out.every((m) => m.ecu === null)).toBe(true);
  });

  it('UDS (22) goes only to the physical ECU 7E0: the gearbox does not answer', async () => {
    const { connector } = await connect('multi_ecu');
    const out = await connector.sendAllEcu(Buffer.from([0x22, 0xf1, 0x90]));
    expect(out.map((m) => m.ecu)).toEqual(['7E8']);
  });
});

describe('simulator: fuel cut on overrun (P1-6)', () => {
  /** First second of the cycle in which the model enters cut (searched for, not hand-written: §14). */
  function firstCutSecond(): number {
    for (let s = CRANK_END_S; s < CRANK_END_S + PARKED_IDLE_S + 300; s += 0.5) if (vehicleStateAt(s * 1000, SCENARIOS.healthy).fuelCut) return s;
    throw new Error('the cycle has no overrun');
  }

  it('the driving cycle has a cut phase consistent with its definition', () => {
    const s = vehicleStateAt(firstCutSecond() * 1000, SCENARIOS.healthy);
    expect(s.mapKPa).toBeLessThan(FUEL_CUT.maxMapKPa);
    expect(s.rpm).toBeGreaterThan(FUEL_CUT.minRpm);
    expect(s.fuelSystemStatus).toBe(0x04);
  });

  it('PID 03 = 04 and PID 44 at maximum during the cut; 02 and λ=1 while cruising', async () => {
    const { connector, advance } = await connect('healthy');
    advance(firstCutSecond() * 1000);
    expect((await connector.send(Buffer.from([0x01, 0x03])))[2]).toBe(0x04);
    const cutLambda = (await connector.send(Buffer.from([0x01, 0x44]))).readUInt16BE(2) / 32768;
    expect(cutLambda).toBeGreaterThan(1.5);
    advance(-firstCutSecond() * 1000 + (CRANK_END_S + PARKED_IDLE_S + 200) * 1000); // crucero a 90 km/h, motor caliente
    expect((await connector.send(Buffer.from([0x01, 0x03])))[2]).toBe(0x02);
    expect((await connector.send(Buffer.from([0x01, 0x44]))).readUInt16BE(2) / 32768).toBeCloseTo(1, 3);
  });
});
