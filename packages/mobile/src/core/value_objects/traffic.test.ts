import { worstTraffic } from './traffic';

describe('worstTraffic (UI paso 5b)', () => {
  it('problema manda sobre todo', () => expect(worstTraffic(['green', 'grey', 'amber', 'red'])).toBe('red'));
  it('revisar manda sobre no disponible y correcto', () => expect(worstTraffic(['green', 'grey', 'amber'])).toBe('amber'));
  it('un dato ausente impide el veredicto correcto', () => expect(worstTraffic(['green', 'green', 'grey'])).toBe('grey'));
  it('todo correcto es correcto', () => expect(worstTraffic(['green', 'green'])).toBe('green'));
  it('sin comprobaciones no hay veredicto', () => expect(worstTraffic([])).toBe('grey'));
});
