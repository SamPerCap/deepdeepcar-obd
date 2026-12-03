import { retrySummaryText } from './extended_retry_view';

describe('retrySummaryText (SPEC 0057)', () => {
  it('one sentence per ECU: unlocked, nothing new, rejected session', () => {
    expect(
      retrySummaryText([
        { ecuAddress: '7E0', sessionRejected: false, retried: 2, promoted: ['0010'], stillProtected: 1 },
        { ecuAddress: '7E1', sessionRejected: false, retried: 1, promoted: [], stillProtected: 1 },
        { ecuAddress: '7E2', sessionRejected: true, retried: 0, promoted: [], stillProtected: 3 }
      ])
    ).toBe(
      [
        'Motor: se ha desbloqueado 1 dato. 1 dato sigue protegido.',
        'Cambio: ningún dato nuevo; 1 dato sigue protegido.',
        'Centralita 7E2: no acepta la sesión extendida; sus datos siguen protegidos.'
      ].join('\n')
    );
  });
  it('all unlocked and empty result', () => {
    expect(retrySummaryText([{ ecuAddress: '7E0', sessionRejected: false, retried: 2, promoted: ['0010', '0011'], stillProtected: 0 }])).toBe(
      'Motor: se han desbloqueado 2 datos.'
    );
    expect(retrySummaryText([])).toBe('No hay datos protegidos que reintentar.');
  });
});
