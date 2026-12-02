import type { AlertId, FiredAlert } from '@/application/services/alert_engine';
import { useAlertStore } from './alert_store';

const alert = (id: string, level: 'critical' | 'warning' | 'info'): FiredAlert => ({ id: id as AlertId, level, measured: 1, threshold: 1, title: id, body: id });

beforeEach(() => useAlertStore.getState().clear());

describe('alert_store (P1-18)', () => {
  it('la más grave primero y sin duplicar por id', () => {
    const s = useAlertStore.getState();
    s.push(alert('cold', 'info'), 1);
    s.push(alert('overheat', 'critical'), 2);
    s.push(alert('cold', 'info'), 3);
    const ids = useAlertStore.getState().alerts.map((a) => a.id);
    expect(ids).toEqual(['overheat', 'cold']);
    expect(useAlertStore.getState().alerts[1].at).toBe(3);
  });
  it('descartar quita solo esa', () => {
    const s = useAlertStore.getState();
    s.push(alert('a', 'warning'), 1);
    s.push(alert('b', 'warning'), 2);
    s.dismiss('a');
    expect(useAlertStore.getState().alerts.map((a) => a.id)).toEqual(['b']);
  });
});
