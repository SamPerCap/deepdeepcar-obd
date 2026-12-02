jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn(),
  logDecision: jest.fn(),
  logZodError: jest.fn()
}));

import { Elm327DeviceConnector } from '@/infrastructure/ble/elm327_device_connector';
import { splitElm327Responses } from '@/infrastructure/ble/elm327_codec';
import { readDtcReport } from '@/application/services/dtc_service';
import { readVin, runUsedCarCheck } from '@/application/services/used_car_service';
import { readSupportedPids } from '@/application/services/trip_service';
import { readHealthSample } from '@/application/services/health_check_service';
import { chooseFuelRoute } from '@/application/services/fuel_consumption';
import { SimulatedEcuPipe, SIM_VIN, encodeDtc, formatResponse } from './simulated_ecu_pipe';
import { CRANK_END_S, CRANK_START_S, PARKED_IDLE_S, SCENARIOS, vehicleStateAt, type ScenarioId } from './vehicle_model';

function clock(startMs = 1_000_000): { now: () => number; advance: (ms: number) => void } {
  let t = startMs;
  return { now: () => t, advance: (ms) => void (t += ms) };
}

async function connect(scenario: ScenarioId, c = clock()): Promise<{ connector: Elm327DeviceConnector; pipe: SimulatedEcuPipe; c: typeof c }> {
  const pipe = new SimulatedEcuPipe(scenario, { now: c.now, latencyMs: 0 });
  const connector = new Elm327DeviceConnector(pipe);
  await connector.connect('SIM:' + scenario);
  return { connector, pipe, c };
}

describe('formatResponse', () => {
  it('a single frame decodes the same', () => {
    expect(splitElm327Responses(formatResponse([0x41, 0x0c, 0x0c, 0x80]) + '\r\r>')[0]).toEqual(Buffer.from([0x41, 0x0c, 0x0c, 0x80]));
  });
  it('an ISO-TP multi-frame message is reassembled with the real parser', () => {
    const bytes = [0x49, 0x02, 0x01, ...Buffer.from(SIM_VIN, 'ascii')];
    expect(splitElm327Responses(formatResponse(bytes) + '\r\r>')[0]).toEqual(Buffer.from(bytes));
  });
  it('encodeDtc encodes type and digits', () => {
    expect(encodeDtc('P0301')).toEqual([0x03, 0x01]);
    expect(encodeDtc('U0100')).toEqual([0xc1, 0x00]);
  });
});

describe('vehicleStateAt', () => {
  it('starts stopped at idle and only then drives (NOTES 2026-11-30)', () => {
    const sc = SCENARIOS.healthy;
    for (const s of [CRANK_END_S + 1, 60, CRANK_END_S + PARKED_IDLE_S - 1]) {
      const st = vehicleStateAt(s * 1000, sc);
      expect(st.engineRunning).toBe(true);
      expect(st.speedKmh).toBe(0);
    }
    const maxSpeed = Math.max(...Array.from({ length: 300 }, (_, i) => vehicleStateAt((CRANK_END_S + PARKED_IDLE_S + i) * 1000, sc).speedKmh));
    expect(maxSpeed).toBeGreaterThan(30);
  });

  it('ignition without starting → resting voltage; cranking → drop; engine running → charging', () => {
    const sc = SCENARIOS.weak_battery;
    expect(vehicleStateAt(0, sc).engineRunning).toBe(false);
    expect(vehicleStateAt(0, sc).voltage).toBeCloseTo(sc.restingVoltage);
    expect(vehicleStateAt((CRANK_START_S + 0.5) * 1000, sc).voltage).toBeCloseTo(sc.crankDipVoltage);
    expect(vehicleStateAt((CRANK_END_S + 10) * 1000, sc).voltage).toBeCloseTo(sc.chargingVoltage, 0);
  });
  it('coolant converges to the scenario target', () => {
    expect(vehicleStateAt(20 * 60_000, SCENARIOS.healthy).coolantC).toBeCloseTo(90, 0);
    expect(vehicleStateAt(20 * 60_000, SCENARIOS.overheating).coolantC).toBeCloseTo(112, 0);
  });
  it('is deterministic', () => {
    expect(vehicleStateAt(123_456, SCENARIOS.healthy)).toEqual(vehicleStateAt(123_456, SCENARIOS.healthy));
  });
});

describe('SimulatedEcuPipe with the real stack', () => {
  it('declares speed-density PIDs (no MAF) → speedDensity path', async () => {
    const { connector } = await connect('healthy');
    const supported = await readSupportedPids(connector);
    expect(supported.has(0x10)).toBe(false);
    expect([0x0b, 0x0c, 0x0f, 0x42, 0x31].every((p) => supported.has(p))).toBe(true);
    expect(chooseFuelRoute(supported)).toBe('speedDensity');
  });

  it('mil_on: confirmed + pending DTC and freeze frame', async () => {
    const { connector } = await connect('mil_on');
    const report = await readDtcReport(connector);
    expect(report.dtcs.map((d) => [d.code, d.status])).toEqual([
      ['P0301', 'stored'],
      ['P0420', 'pending']
    ]);
    expect(report.freezeFrame?.dtc?.code).toBe('P0301');
    expect(report.freezeFrame?.values.length).toBeGreaterThan(0);
    expect(report.errors).toEqual([]);
  });

  it('healthy: no DTC or freeze frame', async () => {
    const { connector } = await connect('healthy');
    const report = await readDtcReport(connector);
    expect(report.dtcs).toEqual([]);
    expect(report.freezeFrame).toBeNull();
  });

  it('synthetic VIN via multi-frame mode 09', async () => {
    const { connector } = await connect('healthy');
    expect(await readVin(connector)).toBe(SIM_VIN);
  });

  it('cleared_dtcs: the used-car check comes out red', async () => {
    const { connector } = await connect('cleared_dtcs');
    const result = await runUsedCarCheck(connector);
    expect(result.verdict).toBe('red');
    expect(result.counters.kmSinceClear).toBe(12);
  });

  it('healthy: the used-car check does not come out red', async () => {
    const { connector } = await connect('healthy');
    expect((await runUsedCarCheck(connector)).verdict).not.toBe('red');
  });

  it('vacuum_leak: LTFT ~+14 % in the health sample', async () => {
    const { connector, c } = await connect('vacuum_leak');
    c.advance(5 * 60_000);
    const sample = await readHealthSample(connector, 0);
    expect(sample.ltft).toBeCloseTo(14, 0);
  });

  it('mode 04 and manufacturer DIDs are not modelled', async () => {
    const pipe = new SimulatedEcuPipe('healthy', { latencyMs: 0 });
    await pipe.open('SIM:healthy');
    expect((await pipe.writeAndRead(Buffer.from('04\r'))).toString()).toContain('NO DATA');
    expect((await pipe.writeAndRead(Buffer.from('22F190\r'))).toString()).toContain('7F2231');
  });

  it('writeAndRead before open throws', async () => {
    await expect(new SimulatedEcuPipe('healthy', { latencyMs: 0 }).writeAndRead(Buffer.from('0100\r'))).rejects.toThrow();
  });
});

describe('scenario «Contacto quitado» (ignition off, UI step 5a)', () => {
  it('the adapter answers the AT commands but the ECU does not: 01 00 fails with UNABLE TO CONNECT', async () => {
    const { connector } = await connect('ignition_off');
    await expect(connector.sendAllEcu(Buffer.from([0x01, 0x00]))).rejects.toThrow(/UNABLE TO CONNECT/);
  });
});
