import {
  buildTimeline,
  groupByDay,
  dayLabel,
  dateTimeLabel,
  summarizeHealthCheck,
  summarizeDtcRead,
  historyItemText,
  historyItemStatus,
  serializeDtcReport,
  deserializeDtcReport,
  type HistoryEventSummary
} from './history_timeline';
import type { RecordingSummary } from '@/services/session_recording_repository';
import type { DtcReport } from '@/application/services/dtc_service';
import type { HealthCheckResult } from '@/application/services/health_check_service';

// Oráculos calculados con Date local en el propio test (§14), nunca literales de epoch.
const at = (y: number, mo: number, d: number, h = 12, mi = 0, s = 0, ms = 0) => new Date(y, mo, d, h, mi, s, ms).getTime();
const NOW = at(2026, 10, 30, 10, 0);

const rec = (id: number, startedAt: number, durationMs = 65000, frameCount = 120): RecordingSummary => ({ id, startedAt, durationMs, frameCount });
const ev = (id: number, kind: HistoryEventSummary['kind'], createdAt: number, summary: HistoryEventSummary['summary']): HistoryEventSummary =>
  ({ id, kind, createdAt, summary }) as HistoryEventSummary;

describe('buildTimeline', () => {
  it('une grabaciones y eventos, ordenado del más reciente al más antiguo, con claves únicas por tipo', () => {
    const recordings = [rec(1, at(2026, 10, 29, 8)), rec(2, at(2026, 10, 30, 9))];
    const events = [
      ev(1, 'dtc_read', at(2026, 10, 30, 9, 30), { stored: 1, pending: 0, freezeFrame: true, errors: 0 }),
      ev(2, 'health_check', at(2026, 10, 28, 20), { verdict: 'green', checks: 4, observations: 0 })
    ];
    const items = buildTimeline(recordings, events);
    const expectedOrder = [...recordings.map((r) => r.startedAt), ...events.map((e) => e.createdAt)].sort((a, b) => b - a);
    expect(items.map((i) => i.at)).toEqual(expectedOrder);
    expect(items.map((i) => i.key)).toEqual(['dtc_read-1', 'recording-2', 'recording-1', 'health_check-2']);
    expect(new Set(items.map((i) => i.key)).size).toBe(items.length);
    expect(items.find((i) => i.kind === 'recording')!.durationMs).toBe(65000);
    expect(items.find((i) => i.kind === 'dtc_read')!.durationMs).toBeNull();
  });

  it('a igual hora, desempata por clave para ser estable', () => {
    const t = at(2026, 10, 30, 9);
    const a = buildTimeline([rec(1, t)], [ev(1, 'report', t, { sections: ['dtc'] })]);
    const b = buildTimeline([rec(1, t)], [ev(1, 'report', t, { sections: ['dtc'] })].reverse());
    expect(a.map((i) => i.key)).toEqual(b.map((i) => i.key));
  });

  it('sin datos: lista vacía', () => {
    expect(buildTimeline([], [])).toEqual([]);
  });
});

describe('groupByDay', () => {
  it('Hoy / Ayer / fecha, con los límites de medianoche local', () => {
    const todayStart = at(2026, 10, 30, 0, 0, 0, 0);
    const yesterdayEnd = todayStart - 1; // 23:59:59.999 de ayer
    const yesterdayStart = at(2026, 10, 29, 0, 0, 0, 0);
    const older = yesterdayStart - 1; // 28 nov, 23:59:59.999
    const items = buildTimeline([rec(1, todayStart), rec(2, yesterdayEnd), rec(3, yesterdayStart), rec(4, older)], []);
    const groups = groupByDay(items, NOW);
    expect(groups.map((g) => g.label)).toEqual(['Hoy', 'Ayer', dayLabel(older, NOW)]);
    expect(groups.map((g) => g.items.map((i) => i.id))).toEqual([[1], [2, 3], [4]]);
  });

  it('etiqueta de fecha: día de la semana, día y mes; el año solo si no es el actual', () => {
    const d = new Date(2026, 10, 24, 15);
    const wd = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][d.getDay()];
    expect(dayLabel(d.getTime(), NOW)).toBe(`${wd} ${d.getDate()} nov`);
    const old = new Date(2025, 0, 3, 9);
    const wdOld = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][old.getDay()];
    expect(dayLabel(old.getTime(), NOW)).toBe(`${wdOld} 3 ene 2025`);
  });

  it('«Ayer» cruza el cambio de mes y de año', () => {
    const now = at(2027, 0, 1, 8);
    const items = buildTimeline([rec(1, at(2026, 11, 31, 22))], []);
    expect(groupByDay(items, now)[0].label).toBe('Ayer');
  });

  it('conserva el orden dentro de cada día', () => {
    const items = buildTimeline([rec(1, at(2026, 10, 30, 1)), rec(2, at(2026, 10, 30, 9)), rec(3, at(2026, 10, 30, 5))], []);
    expect(groupByDay(items, NOW)[0].items.map((i) => i.id)).toEqual([2, 3, 1]);
  });
});

const check = (traffic: ('green' | 'amber' | 'red' | 'grey')[]): HealthCheckResult => ({
  verdict: 'amber',
  sampleCount: 60,
  checks: traffic.map((t, i) => ({ id: (['batteryRest', 'charging', 'thermostat', 'fuelTrim'] as const)[i], label: `c${i}`, traffic: t, message: '', measured: null }))
});

describe('resúmenes', () => {
  it('chequeo: observaciones = ámbar + rojo; sin medida (gris) no cuenta como observación', () => {
    const traffic: ('green' | 'amber' | 'red' | 'grey')[] = ['green', 'amber', 'red', 'grey'];
    const s = summarizeHealthCheck(check(traffic));
    expect(s).toEqual({ verdict: 'amber', checks: 4, observations: traffic.filter((t) => t === 'amber' || t === 'red').length, unavailable: 1 });
  });

  it('averías: cuenta confirmados, pendientes, freeze frame y modos fallidos', () => {
    const report: DtcReport = {
      dtcs: [
        { code: 'P0301', system: 'P', generic: true, status: 'stored' } as DtcReport['dtcs'][number],
        { code: 'P0420', system: 'P', generic: true, status: 'pending' } as DtcReport['dtcs'][number],
        { code: 'P0171', system: 'P', generic: true, status: 'stored' } as DtcReport['dtcs'][number]
      ],
      freezeFrame: null,
      errors: [{ mode: '07', error: 'NO DATA' }]
    };
    expect(summarizeDtcRead(report)).toEqual({ stored: 2, pending: 1, freezeFrame: false, errors: 1 });
  });

  it('texto de fila por tipo', () => {
    const t = at(2026, 10, 30, 9, 5);
    const [r] = buildTimeline([rec(1, t, 125000, 300)], []);
    expect(historyItemText(r)).toEqual({ title: 'Grabación de sesión', detail: '2 min 5 s · 300 tramas' });
    const [d0] = buildTimeline([], [ev(1, 'dtc_read', t, { stored: 0, pending: 0, freezeFrame: false, errors: 0 })]);
    expect(historyItemText(d0).detail).toBe('Sin códigos');
    const [d] = buildTimeline([], [ev(1, 'dtc_read', t, { stored: 2, pending: 1, freezeFrame: true, errors: 0 })]);
    expect(historyItemText(d)).toEqual({ title: 'Lectura de averías', detail: '3 códigos (2 confirmados, 1 pendiente) · freeze frame' });
    const [d1] = buildTimeline([], [ev(1, 'dtc_read', t, { stored: 0, pending: 1, freezeFrame: false, errors: 1 })]);
    expect(historyItemText(d1).detail).toBe('1 código (0 confirmados, 1 pendiente) · 1 modo sin respuesta');
    const [h] = buildTimeline([], [ev(1, 'health_check', t, { verdict: 'green', checks: 4, observations: 0 })]);
    expect(historyItemText(h)).toEqual({ title: 'Chequeo de salud', detail: '4 comprobaciones · sin observaciones' });
    const [h1] = buildTimeline([], [ev(1, 'health_check', t, { verdict: 'red', checks: 4, observations: 1 })]);
    expect(historyItemText(h1).detail).toBe('4 comprobaciones · 1 observación');
    const [p] = buildTimeline([], [ev(1, 'report', t, { sections: ['dtc', 'health'] })]);
    expect(historyItemText(p)).toEqual({ title: 'Informe PDF', detail: '2 secciones: averías, chequeo' });
  });
});

describe('serialización del informe de averías', () => {
  it('ida y vuelta conserva los bytes del freeze frame (Buffer <-> hex)', () => {
    const report: DtcReport = {
      dtcs: [{ code: 'P0301', system: 'P', generic: true, status: 'stored', ecu: '7E8' } as DtcReport['dtcs'][number]],
      freezeFrame: { dtc: { code: 'P0301', system: 'P', generic: true }, values: [{ pid: 0x0c, data: Buffer.from([0x1a, 0xf8]) }] },
      errors: []
    };
    const back = deserializeDtcReport(JSON.parse(JSON.stringify(serializeDtcReport(report))));
    expect(back.freezeFrame!.values[0].data.equals(Buffer.from([0x1a, 0xf8]))).toBe(true);
    expect(back.dtcs).toEqual(report.dtcs);
  });
});

describe('dateTimeLabel', () => {
  it('día relativo + HH:MM con ceros', () => {
    const t = at(2026, 10, 30, 8, 5);
    const d = new Date(t);
    expect(dateTimeLabel(t, NOW)).toBe(`Hoy, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
  });
});

describe('estado de cada fila (UI paso 5b: un dato ausente nunca es Correcto)', () => {
  const t = at(2026, 10, 30, 9, 5);
  const one = (kind: HistoryEventSummary['kind'], summary: HistoryEventSummary['summary']) => buildTimeline([], [ev(1, kind, t, summary)])[0];
  it('averías: confirmadas = problema, pendientes = revisar, sin códigos = correcto', () => {
    expect(historyItemStatus(one('dtc_read', { stored: 1, pending: 0, freezeFrame: false, errors: 0 }))).toBe('red');
    expect(historyItemStatus(one('dtc_read', { stored: 0, pending: 2, freezeFrame: false, errors: 0 }))).toBe('amber');
    expect(historyItemStatus(one('dtc_read', { stored: 0, pending: 0, freezeFrame: false, errors: 0 }))).toBe('green');
  });
  it('averías sin códigos pero con modos sin respuesta: no disponible, no correcto', () => {
    expect(historyItemStatus(one('dtc_read', { stored: 0, pending: 0, freezeFrame: false, errors: 1 }))).toBe('grey');
  });
  it('chequeo: usa el veredicto; uno antiguo en verde con comprobaciones sin datos pasa a no disponible', () => {
    expect(historyItemStatus(one('health_check', { verdict: 'amber', checks: 4, observations: 1 }))).toBe('amber');
    expect(historyItemStatus(one('health_check', { verdict: 'green', checks: 4, observations: 0, unavailable: 2 }))).toBe('grey');
    expect(historyItemStatus(one('health_check', { verdict: 'green', checks: 4, observations: 0, unavailable: 0 }))).toBe('green');
  });
  it('el texto del chequeo cuenta las comprobaciones sin datos', () => {
    expect(historyItemText(one('health_check', { verdict: 'grey', checks: 4, observations: 0, unavailable: 2 })).detail).toBe('4 comprobaciones · sin observaciones · 2 sin datos');
  });
  it('grabaciones e informes no tienen estado', () => {
    expect(historyItemStatus(buildTimeline([rec(1, t)], [])[0])).toBeNull();
    expect(historyItemStatus(one('report', { sections: ['dtc'] }))).toBeNull();
  });
});
