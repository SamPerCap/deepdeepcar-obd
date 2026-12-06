/** SPEC 0061 RF5 — Explorer identification cards (pure view). */
import { unitCards } from './unit_card_view';

describe('unitCards', () => {
  it('engine first, then by address; Spanish labels; absent fields left out', () => {
    const cards = unitCards([
      { ecuAddress: '714', readAt: 1, partNumber: 'ZZZ920SIM01', softwareVersion: '0001', systemName: 'KOMB' },
      { ecuAddress: '710', readAt: 1 },
      { ecuAddress: '7E0', readAt: 1, calibrationIds: ['CAL1', 'CAL2'], cvns: ['A1B2C3D4'], ecuNameText: 'ECM-EngineControl' }
    ]);
    expect(cards.map((c) => c.title)).toEqual(['Motor', 'Pasarela', 'Cuadro de instrumentos']);
    expect(cards[0].fields).toEqual([
      { label: 'Nombre de la centralita', value: 'ECM-EngineControl' },
      { label: 'Calibración (CALID)', value: 'CAL1, CAL2' },
      { label: 'Verificación de calibración (CVN)', value: 'A1B2C3D4' }
    ]);
    expect(cards[1]).toEqual({ key: '710', title: 'Pasarela', address: '710', fields: [], empty: 'Responde, pero no ha dado su identificación.' });
    expect(cards[2].fields).toEqual([
      { label: 'Referencia', value: 'ZZZ920SIM01' },
      { label: 'Versión de software', value: '0001' },
      { label: 'Sistema', value: 'KOMB' }
    ]);
  });
});
