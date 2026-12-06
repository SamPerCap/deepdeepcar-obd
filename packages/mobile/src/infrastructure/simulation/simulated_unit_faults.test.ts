/** SPEC 0063 AC3/AC4 — simulator end to end: per-unit fault memory (19 02/19 06), mode 06 and mode 0A. */
jest.mock('@/lib/logger', () => ({ logDebug: jest.fn(), logInfo: jest.fn(), logWarn: jest.fn(), logError: jest.fn(), logDecision: jest.fn(), logZodError: jest.fn() }));

import { Elm327DeviceConnector } from '@/infrastructure/ble/elm327_device_connector';
import { mergeUnitDtcs, readDtcReport, ASK_A_WORKSHOP_TEXT } from '@/application/services/dtc_service';
import { NOT_OFFERED_TEXT, readUnitDtcs, TOO_LONG_TEXT } from '@/application/services/unit_dtc_service';
import { readMonitorResults } from '@/application/services/monitor_results_service';
import { ecuName } from '@/core/constants/ecu_names';
import { groupDtcsByUnit, NO_FAULTS_TEXT } from '@/lib/unit_dtc_view';
import { deserializeDtcReport, serializeDtcReport } from '@/lib/history_timeline';
import { encodeDtc, SIM_EXTENDED_DATA, SIM_MONITOR_TESTS, SIM_UNIT_FAULTS, SimulatedEcuPipe, type SimulatedEcuOptions } from './simulated_ecu_pipe';

async function setup(options: Partial<SimulatedEcuOptions> = {}) {
  const pipe = new SimulatedEcuPipe('vag_gateway', { latencyMs: 0, ...options });
  const connector = new Elm327DeviceConnector(pipe);
  await connector.connect('SIM:vag_gateway');
  return { pipe, connector };
}

/** Same wiring as health_actions.readDtcs, without the app mutex. */
async function readAll(connector: Elm327DeviceConnector, units: string[]) {
  const obd = await readDtcReport(connector);
  const unitResults = await readUnitDtcs({ request: (ecu, data) => connector.send(data, ecu) }, units);
  const monitors = await readMonitorResults({
    request: async (data) => {
      const messages = await connector.sendAllEcu(data);
      return (messages.find((m) => m.ecu === '7E8') ?? messages[0]).data;
    }
  });
  return mergeUnitDtcs(obd, unitResults, monitors);
}

const hex = (b: number[]): string => Buffer.from(b).toString('hex').toUpperCase();
const UNITS = ['7E0', '710', '714', '746'];

describe('SIM:vag_gateway fault memory (SPEC 0063)', () => {
  it('AC3: 714 two DTCs under «Cuadro de instrumentos», 710 «Sin averías», 746 «no ofrece»; history keeps all three', async () => {
    const { connector } = await setup();
    const report = await readAll(connector, UNITS);

    const faults = SIM_UNIT_FAULTS['714']!;
    const cluster = report.units!.find((u) => u.ecu === '714')!;
    expect(cluster.outcome).toBe('ok');
    expect(cluster.dtcs.map((d) => d.code)).toEqual(faults.map(([c, ftb]) => `${c}-${ftb.toString(16).toUpperCase().padStart(2, '0')}`));
    const [confirmed] = faults;
    expect(cluster.dtcs[0].extendedHex).toBe(hex([0x59, 0x06, ...encodeDtc(confirmed[0]), confirmed[1], confirmed[2], ...SIM_EXTENDED_DATA]));
    expect(cluster.dtcs[1].extendedHex).toBeUndefined(); // not confirmed → no 19 06

    const groups = groupDtcsByUnit(report);
    const g714 = groups.find((g) => g.key === '714')!;
    expect(g714.title).toBe(ecuName('714'));
    expect(g714.dtcs.map((d) => d.udsCode).sort()).toEqual(cluster.dtcs.map((d) => d.code).sort());
    expect(g714.dtcs.find((d) => d.system === 'B')?.description).toBe(ASK_A_WORKSHOP_TEXT);
    expect(groups.find((g) => g.key === '710')?.note).toBe(NO_FAULTS_TEXT);
    expect(groups.find((g) => g.key === '746')?.note).toBe(NOT_OFFERED_TEXT);
    // This scenario's engine stores nothing: its own 19 02 answers an empty list.
    expect(groups.find((g) => g.key === 'engine')?.note).toBe(NO_FAULTS_TEXT);

    const back = deserializeDtcReport(JSON.parse(JSON.stringify(serializeDtcReport(report))));
    expect(back.units?.map((u) => [u.ecu, u.outcome])).toEqual([
      ['7E0', 'ok'],
      ['710', 'ok'],
      ['714', 'ok'],
      ['746', 'not_offered']
    ]);
    expect(back.dtcs).toEqual(report.dtcs);
  });

  it('without flow control the 714 list (two CAN frames) is reported «demasiado larga», the rest still read', async () => {
    const { connector } = await setup({ noFlowControl: true });
    const results = await readUnitDtcs({ request: (ecu, data) => connector.send(data, ecu) }, ['714', '710']);
    expect(results.map((r) => [r.ecu, r.outcome, r.message ?? null])).toEqual([
      ['714', 'too_long', TOO_LONG_TEXT],
      ['710', 'ok', null]
    ]);
  });

  it('AC4: mode 06 shows every simulated test and the A3 failure', async () => {
    const { connector } = await setup();
    const report = await readAll(connector, ['7E0']);
    expect(report.monitors?.map((t) => t.mid)).toEqual(SIM_MONITOR_TESTS.map(([mid]) => mid));
    expect(report.monitors?.filter((t) => !t.pass).map((t) => t.mid)).toEqual(SIM_MONITOR_TESTS.filter(([, , , v, min, max]) => v < min || v > max).map(([mid]) => mid));
    expect(report.monitors?.find((t) => t.mid === 0xa3)?.pass).toBe(false);
  });

  it('AC5 on the simulator: 0A gets NRC 0x11 and adds nothing', async () => {
    const { pipe, connector } = await setup();
    const report = await readDtcReport(connector);
    expect(pipe.requests).toContain('0A');
    expect(report.errors).toEqual([]);
    expect(report.dtcs.some((d) => d.permanent)).toBe(false);
  });

  it('only read-only requests reached the bus', async () => {
    const { pipe, connector } = await setup();
    await readAll(connector, UNITS);
    const services = new Set(pipe.requests.filter((r) => !r.startsWith('AT')).map((r) => r.slice(0, 2)));
    for (const s of services) expect(['01', '02', '03', '06', '07', '09', '0A', '10', '19', '22', '3E']).toContain(s);
    expect(pipe.requests.filter((r) => r.startsWith('19')).every((r) => /^19(02|06)/.test(r))).toBe(true);
  });
});
