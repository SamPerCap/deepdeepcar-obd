import { trafficBadge, severityBadge, statusA11yLabel } from './status_badge';

describe('status_badge (U6: state not only by color)', () => {
  it('each traffic light has a distinct word and icon', () => {
    const all = (['green', 'amber', 'red', 'grey'] as const).map(trafficBadge);
    expect(all.map((b) => b.word)).toEqual(['Correcto', 'Revisar', 'Problema', 'No disponible']);
    expect(new Set(all.map((b) => b.icon)).size).toBe(4);
  });
  it('DTC severities with their own word', () => {
    expect(severityBadge('high').word).toBe('Grave');
    expect(severityBadge('medium').word).toBe('Moderada');
    expect(severityBadge('low').word).toBe('Leve');
    expect(severityBadge('unknown').word).toBe('Sin clasificar');
  });
  it('accessibility label includes word, title and detail', () => {
    expect(statusA11yLabel(trafficBadge('red'), 'Batería', '11,9 V')).toBe('Problema. Batería. 11,9 V');
    expect(statusA11yLabel(trafficBadge('green'), 'Batería')).toBe('Correcto. Batería');
  });
});
