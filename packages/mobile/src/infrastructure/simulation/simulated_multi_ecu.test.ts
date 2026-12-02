/** Auditoría P1-1 + P1-6 — simulador con dos ECU (7E8 motor, 7E9 cambio) y corte de inyección. */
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
  it('en broadcast responden motor y cambio, cada uno con su CAN-ID', async () => {
    const { connector, pipe } = await connect('multi_ecu');
    const out = await connector.sendAllEcu(Buffer.from([0x01, 0x00]));
    expect(out.map((m) => m.ecu)).toEqual(['7E8', '7E9']);
    expect(pipe.requests).toContain('ATSH7DF');
  });

  it('los DTC del cambio aparecen etiquetados con su ECU; el motor sigue limpio', async () => {
    const { connector } = await connect('multi_ecu');
    const report = await readDtcReport(connector);
    expect(report.dtcs.map((d) => [d.code, d.ecu, d.status])).toEqual(
      SCENARIOS.multi_ecu.tcmStoredDtcs.map((code) => [code, '7E9', 'stored'])
    );
  });

  it('los PIDs soportados salen del motor (7E8), no del cambio', async () => {
    const { connector } = await connect('multi_ecu');
    const supported = await readSupportedPids(connector);
    expect(supported.has(0x0c)).toBe(true);
  });

  it('con ATH0 (adaptador sin cabeceras) también se leen las dos respuestas, sin CAN-ID', async () => {
    const { connector } = await connect('multi_ecu', {
      ...DEFAULT_ELM327_OPTIONS,
      initSequence: DEFAULT_ELM327_OPTIONS.initSequence.map((c) => (c === 'ATH1' ? 'ATH0' : c))
    });
    const out = await connector.sendAllEcu(Buffer.from([0x03]));
    expect(out).toHaveLength(2);
    expect(out.every((m) => m.ecu === null)).toBe(true);
  });

  it('UDS (22) va solo a la ECU física 7E0: el cambio no contesta', async () => {
    const { connector } = await connect('multi_ecu');
    const out = await connector.sendAllEcu(Buffer.from([0x22, 0xf1, 0x90]));
    expect(out.map((m) => m.ecu)).toEqual(['7E8']);
  });
});

describe('simulador: corte de inyección en retención (P1-6)', () => {
  /** Primer segundo del ciclo en el que el modelo entra en corte (se busca, no se escribe a mano: §14). */
  function firstCutSecond(): number {
    for (let s = CRANK_END_S; s < CRANK_END_S + PARKED_IDLE_S + 300; s += 0.5) if (vehicleStateAt(s * 1000, SCENARIOS.healthy).fuelCut) return s;
    throw new Error('el ciclo no tiene retención');
  }

  it('el ciclo de conducción tiene una fase de corte coherente con su definición', () => {
    const s = vehicleStateAt(firstCutSecond() * 1000, SCENARIOS.healthy);
    expect(s.mapKPa).toBeLessThan(FUEL_CUT.maxMapKPa);
    expect(s.rpm).toBeGreaterThan(FUEL_CUT.minRpm);
    expect(s.fuelSystemStatus).toBe(0x04);
  });

  it('PID 03 = 04 y PID 44 al máximo durante el corte; 02 y λ=1 en crucero', async () => {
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
