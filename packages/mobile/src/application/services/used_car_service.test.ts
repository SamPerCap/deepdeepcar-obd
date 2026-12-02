/** SPEC 0048 — revisión de segunda mano. Oráculos derivados de USED_CAR_THRESHOLDS (no números sueltos). */
const mockLogDecision = jest.fn();
jest.mock('@/lib/logger', () => ({
  logDebug: jest.fn(),
  logInfo: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn(),
  logZodError: jest.fn(),
  logDecision: (...a: unknown[]) => mockLogDecision(...a)
}));

import { evaluateUsedCar, readVin, runUsedCarCheck, USED_CAR_THRESHOLDS as T, type ClearCounters } from './used_car_service';
import type { DtcReport, ObdRequester } from './dtc_service';
import { encodeReadiness, type ReadinessStatus } from '@/core/value_objects/readiness';
import { Elm327Error } from '@/infrastructure/ble/elm327_errors';

const readiness = (incomplete = 0, milOn = false): ReadinessStatus => ({
  milOn,
  dtcCount: 0,
  compressionIgnition: false,
  monitors: (['catalyst', 'evap', 'o2Sensor', 'o2Heater'] as const).map((id, i) => ({ id, continuous: false, complete: i >= incomplete }))
});
const noDtc: DtcReport = { dtcs: [], freezeFrame: null, errors: [] };
const counters = (km: number | null, wu: number | null, milKm: number | null = 0): ClearCounters => ({
  warmUpsSinceClear: wu,
  kmSinceClear: km,
  kmWithMil: milKm,
  minutesWithMil: milKm === null ? null : 0,
  minutesSinceClear: null
});
const check = (r: ReturnType<typeof evaluateUsedCar>, id: string): string | undefined => r.checks.find((c) => c.id === id)?.traffic;

describe('evaluateUsedCar — borrado reciente (límites)', () => {
  it.each([
    [T.recentClearKmRed - 1, 100, 'red'],
    [T.recentClearKmRed, 100, 'amber'],
    [T.recentClearKmAmber - 1, 100, 'amber'],
    [T.recentClearKmAmber, 100, 'green'],
    [5000, T.recentClearWarmUpsRed - 1, 'red'],
    [5000, T.recentClearWarmUpsAmber - 1, 'amber'],
    [5000, T.recentClearWarmUpsAmber, 'green'],
    [null, null, 'grey']
  ])('km=%s, arranques=%s → %s', (km, wu, expected) => {
    expect(check(evaluateUsedCar(readiness(), noDtc, counters(km, wu)), 'recentClear')).toBe(expected);
  });

  it('borrado reciente + monitores incompletos → rojo global y mensaje lo menciona', () => {
    const r = evaluateUsedCar(readiness(T.incompleteMonitorsAmber), noDtc, counters(10, 2));
    expect(r.verdict).toBe('red');
    expect(r.checks[0].message).toMatch(/autodiagnósticos sin completar/);
  });
});

describe('evaluateUsedCar — resto de reglas', () => {
  it('monitores incompletos por debajo / en el umbral', () => {
    expect(check(evaluateUsedCar(readiness(T.incompleteMonitorsAmber - 1), noDtc, counters(5000, 100)), 'monitors')).toBe('green');
    expect(check(evaluateUsedCar(readiness(T.incompleteMonitorsAmber), noDtc, counters(5000, 100)), 'monitors')).toBe('amber');
  });

  it('uso con MIL: encendido rojo, histórico ámbar, desconocido gris', () => {
    expect(check(evaluateUsedCar(readiness(0, true), noDtc, counters(5000, 100)), 'milHistory')).toBe('red');
    expect(check(evaluateUsedCar(readiness(), noDtc, counters(5000, 100, 12)), 'milHistory')).toBe('amber');
    expect(check(evaluateUsedCar(readiness(), noDtc, counters(5000, 100, null)), 'milHistory')).toBe('grey');
  });

  it('UI paso 5b: modos 03/07 sin respuesta → averías no disponibles, y el veredicto no es verde', () => {
    const failed = { ...noDtc, errors: [{ mode: '03', error: 'NO DATA' }, { mode: '07', error: 'NO DATA' }] };
    const r = evaluateUsedCar(readiness(), failed, counters(5000, 100));
    expect(check(r, 'storedDtc')).toBe('grey');
    expect(check(r, 'pendingDtc')).toBe('grey');
    expect(r.verdict).toBe('grey');
  });
  it('UI paso 5b: sin monitores informados → no disponible', () => {
    expect(check(evaluateUsedCar({ ...readiness(), monitors: [] }, noDtc, counters(5000, 100)), 'monitors')).toBe('grey');
  });

  it('coche limpio → verde y 5 decisiones registradas', () => {
    mockLogDecision.mockClear();
    expect(evaluateUsedCar(readiness(), noDtc, counters(5000, 100)).verdict).toBe('green');
    expect(mockLogDecision).toHaveBeenCalledTimes(5);
  });
});

describe('readVin', () => {
  it('formato no CAN: 5 líneas 49 02 0N desordenadas', async () => {
    const vin = 'WVWZZZ1KZAM700000';
    const padded = Buffer.concat([Buffer.alloc(3), Buffer.from(vin, 'ascii')]); // 20 bytes = 5 x 4
    const lines = [0, 1, 2, 3, 4].map((n) => Buffer.from([0x49, 0x02, n + 1, ...padded.subarray(n * 4, n * 4 + 4)]));
    await expect(readVin({ sendAll: async () => [lines[2], lines[0], lines[4], lines[1], lines[3]] })).resolves.toBe(vin);
  });
});

describe('runUsedCarCheck', () => {
  it('lee monitores, contadores, DTC y VIN; PID no soportado → null', async () => {
    const vin = 'WVWZZZ1KZAM700000';
    const sent: string[] = [];
    const requester: ObdRequester = {
      async sendAll(req) {
        const k = req.toString('hex');
        sent.push(k);
        const map: Record<string, number[]> = {
          '0101': [0x41, 0x01, ...encodeReadiness(readiness())],
          '0130': [0x41, 0x30, 3],
          '0131': [0x41, 0x31, 0x00, 0x32], // 50 km
          '0121': [0x41, 0x21, 0x00, 0x00],
          '0902': [0x49, 0x02, 0x01, ...Buffer.from(vin, 'ascii')]
        };
        if (map[k]) return [Buffer.from(map[k])];
        if (k === '03') return [Buffer.from([0x43, 0x00])];
        throw new Elm327Error('ELM327: NO DATA (no response from ECU)');
      }
    };
    const r = await runUsedCarCheck(requester);
    expect(r.counters).toEqual({ warmUpsSinceClear: 3, kmSinceClear: 50, kmWithMil: 0, minutesWithMil: null, minutesSinceClear: null });
    expect(r.vin).toBe(vin);
    expect(r.verdict).toBe('red'); // 50 km < recentClearKmRed
    expect(sent.some((s) => s.startsWith('04'))).toBe(false);
  });
});
