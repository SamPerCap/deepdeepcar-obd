import { decodeReadiness, type MonitorId, type ReadinessStatus } from '@/core/value_objects/readiness';
import { MONITOR_ADVICE, MONITOR_GUIDE_DISCLAIMER, MONITOR_GUIDE_SAFETY, buildMonitorGuide } from './monitor_guide';

const status = (monitors: [MonitorId, boolean][], over: Partial<ReadinessStatus> = {}): ReadinessStatus => ({
  milOn: false, dtcCount: 0, compressionIgnition: false, monitors: monitors.map(([id, complete]) => ({ id, complete, continuous: false })), ...over
});

describe('buildMonitorGuide (SPEC 0087 AC10)', () => {
  it('lists only the incomplete ones, cold start first and otherwise in the car order', () => {
    const g = buildMonitorGuide(status([['misfire', true], ['catalyst', false], ['evap', false], ['o2Sensor', false], ['o2Heater', false]]));
    expect(g.items.map((i) => i.id)).toEqual(['evap', 'o2Heater', 'catalyst', 'o2Sensor']);
    expect(g.headline).toBe('Faltan 4 de 5 por completar.');
    expect(g.notes).toEqual([]);
  });

  it('one left, all complete, and none reported', () => {
    expect(buildMonitorGuide(status([['evap', false], ['egr', true]])).headline).toBe('Falta 1 de 2 por completar.');
    expect(buildMonitorGuide(status([['evap', true]]))).toMatchObject({ items: [], headline: expect.stringMatching(/completados/) });
    expect(buildMonitorGuide(status([])).headline).toMatch(/no informa/);
  });

  it('sends to the faults first', () => {
    expect(buildMonitorGuide(status([['evap', false]], { dtcCount: 1 })).notes[0]).toMatch(/Averías/);
    expect(buildMonitorGuide(status([['evap', true]], { milOn: true })).notes).toHaveLength(1);
  });

  it('a diesel gets the list without petrol advice', () => {
    const g = buildMonitorGuide(status([['pmFilter', false], ['egr', false]], { compressionIgnition: true }));
    expect(g.items).toEqual([{ id: 'pmFilter', advice: null }, { id: 'egr', advice: null }]);
    expect(g.notes[0]).toMatch(/gasolina/);
  });

  it('every petrol monitor the decoder knows has advice', () => {
    const all = decodeReadiness(Buffer.from([0, 0x77, 0xff, 0xff]), true).monitors;
    expect(all).toHaveLength(11);
    for (const m of all) expect(MONITOR_ADVICE[m.id]).toBeDefined();
  });

  it('no text asks for a speed, for clearing codes or for the phone while driving', () => {
    for (const a of Object.values(MONITOR_ADVICE)) expect(`${a.checks} ${a.driving}`).not.toMatch(/km\/h|borra|móvil|autopista|fondo/i);
    expect(MONITOR_GUIDE_SAFETY).toMatch(/móvil guardado.*límites/);
    expect(MONITOR_GUIDE_DISCLAIMER).toMatch(/evita ambas cosas/);
  });
});
