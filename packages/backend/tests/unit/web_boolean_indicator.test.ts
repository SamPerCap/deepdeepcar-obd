import { renderBooleanIndicator } from '../../public/js/boolean_indicator.js';

/**
 * SPEC 0019 §0.1 (Reconciliación de alcance, hallazgo 0.1): `BooleanIndicator` no existe
 * en el web; el bloque `.sensor-bitfield` de `dashboard.js:renderSensorCard` se extrae a
 * este módulo puro y debe producir salida BYTE-IDÉNTICA a la que hoy asegura
 * `web_dashboard_viewmodel.test.ts:158-173` (CA7: esa suite sigue verde tras la extracción).
 */
describe('renderBooleanIndicator (SPEC 0019 §0.1/§3)', () => {
  it('ON: matches the exact legacy .sensor-bitfield--on contract byte for byte', () => {
    const el = renderBooleanIndicator(true);

    expect(el).toBeInstanceOf(HTMLElement);
    expect(el.tagName).toBe('DIV');
    expect(el.className).toBe('sensor-bitfield sensor-bitfield--on');
    expect(el.classList.contains('sensor-bitfield')).toBe(true);
    expect(el.classList.contains('sensor-bitfield--on')).toBe(true);
    expect(el.getAttribute('data-on')).toBe('true');
    expect(el.dataset.on).toBe('true');
    expect(el.textContent).toBe('ON');
  });

  it('OFF: matches the exact legacy .sensor-bitfield--off contract byte for byte', () => {
    const el = renderBooleanIndicator(false);

    expect(el.className).toBe('sensor-bitfield sensor-bitfield--off');
    expect(el.classList.contains('sensor-bitfield--off')).toBe(true);
    expect(el.getAttribute('data-on')).toBe('false');
    expect(el.dataset.on).toBe('false');
    expect(el.textContent).toBe('OFF');
  });

  it('data is set via textContent, never innerHTML (XSS-safe by construction)', () => {
    const el = renderBooleanIndicator(true);
    expect(el.innerHTML).toBe('ON');
    expect(el.querySelector('*')).toBeNull();
  });

  it('returns a fresh, independent element on every call', () => {
    const a = renderBooleanIndicator(true);
    const b = renderBooleanIndicator(true);
    expect(a).not.toBe(b);
    a.textContent = 'MUTATED';
    expect(b.textContent).toBe('ON');
  });

  it('never throws for truthy/falsy non-boolean inputs (defensive coercion)', () => {
    expect(() => renderBooleanIndicator(1 as unknown as boolean)).not.toThrow();
    expect(renderBooleanIndicator(1 as unknown as boolean).textContent).toBe('ON');
    expect(() => renderBooleanIndicator(0 as unknown as boolean)).not.toThrow();
    expect(renderBooleanIndicator(0 as unknown as boolean).textContent).toBe('OFF');
  });
});
