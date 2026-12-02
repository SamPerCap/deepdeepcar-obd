import { sortDtcs, dtcSummary, dtcNextStep, DTC_GLOSSARY } from './dtc_advice';

type Sev = 'low' | 'medium' | 'high' | 'unknown';
const d = (code: string, severity: Sev, status: 'stored' | 'pending' = 'stored') => ({ code, severity, status });

describe('dtc_advice (P1-19)', () => {
  it('ordena por gravedad y confirmadas antes que pendientes', () => {
    const out = sortDtcs([d('P1', 'low'), d('P2', 'high', 'pending'), d('P3', 'unknown'), d('P4', 'high'), d('P5', 'medium')]);
    expect(out.map((x) => x.code)).toEqual(['P4', 'P2', 'P5', 'P3', 'P1']);
  });
  it('no muta la entrada', () => {
    const input = [d('P1', 'low'), d('P2', 'high')];
    sortDtcs(input);
    expect(input[0].code).toBe('P1');
  });
  it('resumen en lenguaje llano con plurales', () => {
    expect(dtcSummary([])).toBe('Sin averías');
    expect(dtcSummary([d('P1', 'high')])).toBe('1 avería grave');
    expect(dtcSummary([d('P1', 'high'), d('P2', 'low'), d('P3', 'low')])).toBe('1 avería grave · 2 leves');
    expect(dtcSummary([d('P1', 'medium'), d('P2', 'medium'), d('P3', 'unknown')])).toBe('2 averías moderadas · 1 sin clasificar');
  });
  it('qué hago ahora según la peor avería', () => {
    expect(dtcNextStep([])).toMatch(/nada que hacer/i);
    expect(dtcNextStep([d('P1', 'low'), d('P2', 'high')])).toMatch(/Para en cuanto sea seguro/);
    expect(dtcNextStep([d('P1', 'medium')])).toMatch(/taller esta semana/);
    expect(dtcNextStep([d('P1', 'low')])).toMatch(/próximo mantenimiento/);
    expect(dtcNextStep([d('P1', 'unknown')])).toMatch(/taller/);
  });
  it('solo pendientes: avisa de que aún no está confirmada', () => {
    expect(dtcNextStep([d('P1', 'medium', 'pending')])).toMatch(/pendiente/i);
    expect(dtcNextStep([d('P1', 'medium', 'pending'), d('P2', 'low')])).not.toMatch(/pendiente/i);
  });
  it('glosario explica confirmada, pendiente, testigo y freeze frame', () => {
    expect(Object.keys(DTC_GLOSSARY)).toEqual(['confirmada', 'pendiente', 'testigo', 'freezeFrame']);
  });
});
