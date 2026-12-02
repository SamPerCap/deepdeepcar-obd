import { alertAdvice, ALERT_VIBRATION, alertBadge } from './alert_view';

describe('alert_view (P1-18)', () => {
  it('advice per level', () => {
    expect(alertAdvice('critical')).toMatch(/Para en cuanto sea seguro/);
    expect(alertAdvice('warning')).toMatch(/taller/);
    expect(alertAdvice('info')).toMatch(/informativo/i);
  });
  it('different vibration per level', () => {
    const ps = [ALERT_VIBRATION.critical, ALERT_VIBRATION.warning, ALERT_VIBRATION.info].map((p) => p.join(','));
    expect(new Set(ps).size).toBe(3);
  });
  it('badge with a word', () => {
    expect(alertBadge('critical').word).toBe('Peligro');
    expect(alertBadge('warning').word).toBe('Aviso');
    expect(alertBadge('info').word).toBe('Info');
  });
});
