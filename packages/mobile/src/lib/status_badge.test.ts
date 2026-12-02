import { trafficBadge, severityBadge, statusA11yLabel } from './status_badge';

describe('status_badge (U6: estado no solo por color)', () => {
  it('cada semáforo tiene palabra e icono distintos', () => {
    const all = (['green', 'amber', 'red', 'grey'] as const).map(trafficBadge);
    expect(all.map((b) => b.word)).toEqual(['Correcto', 'Revisar', 'Problema', 'No disponible']);
    expect(new Set(all.map((b) => b.icon)).size).toBe(4);
  });
  it('gravedades de DTC con palabra propia', () => {
    expect(severityBadge('high').word).toBe('Grave');
    expect(severityBadge('medium').word).toBe('Moderada');
    expect(severityBadge('low').word).toBe('Leve');
    expect(severityBadge('unknown').word).toBe('Sin clasificar');
  });
  it('etiqueta de accesibilidad incluye palabra, título y detalle', () => {
    expect(statusA11yLabel(trafficBadge('red'), 'Batería', '11,9 V')).toBe('Problema. Batería. 11,9 V');
    expect(statusA11yLabel(trafficBadge('green'), 'Batería')).toBe('Correcto. Batería');
  });
});
