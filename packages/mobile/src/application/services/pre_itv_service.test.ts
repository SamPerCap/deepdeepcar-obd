/** SPEC 0047 — monitores (PID 01/41) y veredicto pre-ITV. Oráculo: encodeReadiness (inversa). */
const mockLogDecision = jest.fn();
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn(),
  logZodError: jest.fn(),
  logDecision: (...a: unknown[]) => mockLogDecision(...a)
}));

import fc from 'fast-check';
import { decodeReadiness, encodeReadiness, type MonitorId, type ReadinessStatus } from '@/core/value_objects/readiness';
import { evaluatePreItv, runPreItv } from './pre_itv_service';
import type { DtcReport, ObdRequester, ReportedDtc } from './dtc_service';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';
import { encodeDtc } from '@/core/value_objects/dtc';

const SPARK: MonitorId[] = ['catalyst', 'heatedCatalyst', 'evap', 'secondaryAir', 'acRefrigerant', 'o2Sensor', 'o2Heater', 'egr'];
const DIESEL: MonitorId[] = ['nmhcCatalyst', 'noxScr', 'boostPressure', 'exhaustSensor', 'pmFilter', 'egr'];
const CONT: MonitorId[] = ['misfire', 'fuelSystem', 'components'];

const statusArb = fc.boolean().chain((ci) =>
  fc.record({
    milOn: fc.boolean(),
    dtcCount: fc.integer({ min: 0, max: 127 }),
    compressionIgnition: fc.constant(ci),
    cont: fc.subarray(CONT).chain((ids) => fc.tuple(...ids.map(() => fc.boolean())).map((c) => ids.map((id, i) => ({ id, continuous: true, complete: c[i] })))),
    nonCont: fc.subarray(ci ? DIESEL : SPARK).chain((ids) => fc.tuple(...ids.map(() => fc.boolean())).map((c) => ids.map((id, i) => ({ id, continuous: false, complete: c[i] }))))
  })
);

describe('decodeReadiness', () => {
  it('round-trip encode→decode para cualquier combinación de monitores (fast-check)', () => {
    fc.assert(
      fc.property(statusArb, (s) => {
        const status: ReadinessStatus = { milOn: s.milOn, dtcCount: s.dtcCount, compressionIgnition: s.compressionIgnition, monitors: [...s.cont, ...s.nonCont] };
        const decoded = decodeReadiness(encodeReadiness(status), true);
        const sortById = (m: readonly { id: string }[]): string[] => m.map((x) => JSON.stringify(x)).sort();
        expect(decoded.milOn).toBe(status.milOn);
        expect(decoded.dtcCount).toBe(status.dtcCount);
        expect(sortById(decoded.monitors)).toEqual(sortById(status.monitors));
      })
    );
  });

  it('PID 41 no expone MIL ni nº DTC', () => {
    expect(decodeReadiness(Buffer.from([0x85, 0x07, 0x00, 0x00]), false)).toMatchObject({ milOn: false, dtcCount: null });
  });

  it('menos de 4 bytes lanza', () => {
    expect(() => decodeReadiness(Buffer.from([0, 0, 0]), true)).toThrow();
  });
});

const dtc = (code: string, status: 'stored' | 'pending'): ReportedDtc => ({
  code,
  status,
  system: 'P',
  generic: true,
  description: 'x',
  severity: 'medium',
  known: true
});
const report = (dtcs: ReportedDtc[]): DtcReport => ({ dtcs, freezeFrame: null, errors: [] });
const ready = (complete: boolean[], milOn = false): ReadinessStatus => ({
  milOn,
  dtcCount: 0,
  compressionIgnition: false,
  monitors: complete.map((c, i) => ({ id: SPARK[i], continuous: false, complete: c }))
});

describe('evaluatePreItv (tabla de decisión)', () => {
  const cases: Array<[string, ReadinessStatus, ReportedDtc[], string]> = [
    ['todo OK', ready([true, true, true]), [], 'green'],
    ['monitor incompleto', ready([true, false]), [], 'amber'],
    ['DTC pendiente', ready([true]), [dtc('P0171', 'pending')], 'amber'],
    ['DTC confirmado', ready([true]), [dtc('P0420', 'stored')], 'red'],
    ['MIL encendido sin DTC leídos', ready([true], true), [], 'red'],
    ['sin monitores informados', ready([]), [], 'grey']
  ];

  it('dtcCount de PID 01 > 0 sin DTC leídos → rojo; modo 03 fallido → ámbar', () => {
    expect(evaluatePreItv({ ...ready([true]), dtcCount: 2 }, report([])).verdict).toBe('red');
    expect(evaluatePreItv(ready([true]), { ...report([]), errors: [{ mode: '03', error: 'CAN ERROR' }] }).verdict).toBe('amber');
  });
  it('UI paso 5b: modo 07 sin respuesta → pendientes no disponibles, no «sin averías pendientes»', () => {
    const r = evaluatePreItv(ready([true]), { ...report([]), errors: [{ mode: '07', error: 'NO DATA' }] });
    const pending = r.checks.find((c) => c.id === 'pendingDtc');
    expect(pending?.traffic).toBe('grey');
    expect(pending?.message).toMatch(/no se pudieron leer/i);
    expect(r.verdict).toBe('grey');
  });
  it.each(cases)('%s → %s', (_n, r, d, expected) => {
    expect(evaluatePreItv(r, report(d)).verdict).toBe(expected);
  });

  it('registra una decisión por regla con medido y umbral', () => {
    mockLogDecision.mockClear();
    evaluatePreItv(ready([true, false]), report([]));
    expect(mockLogDecision).toHaveBeenCalledTimes(4);
    expect(mockLogDecision).toHaveBeenCalledWith('pre_itv', expect.objectContaining({ rule: 'monitors.incomplete', measured: 1, threshold: 0, result: 'amber' }));
  });

  it('el mensaje de monitores nombra los incompletos', () => {
    const r = evaluatePreItv(ready([true, false, false]), report([]));
    expect(r.checks.find((c) => c.id === 'monitors')?.message).toMatch(/Catalizador calefactado, Vapores/);
  });
});

describe('runPreItv', () => {
  it('lee PID 01 + DTC y no envía modo 04', async () => {
    const sent: string[] = [];
    const data = encodeReadiness({ milOn: true, dtcCount: 1, compressionIgnition: false, monitors: [{ id: 'catalyst', continuous: false, complete: true }] });
    const requester: ObdRequester = {
      async sendAll(req) {
        const k = req.toString('hex');
        sent.push(k);
        if (k === '0101') return [Buffer.from([0x41, 0x01, ...data])];
        if (k === '03') return [Buffer.from([0x43, 0x01, ...encodeDtc('P0420')])];
        throw new Elm327Error('ELM327: NO DATA (no response from ECU)');
      }
    };
    const r = await runPreItv(requester);
    expect(r.verdict).toBe('red');
    expect(r.readiness.milOn).toBe(true);
    expect(sent.some((s) => s.startsWith('04'))).toBe(false);
  });
});
