import {
  VIZ_LABEL,
  renderWidgetCard,
  renderEmptySlot,
  buildWidgetsGrid,
  mountLineWidget,
  renderTlmModalBody,
} from '../../public/js/views/widgets_grid.js';
import { DISPLAY_META, MAX_WIDGETS, getDisplayMeta } from '../../public/js/sensor_display_catalog.js';

describe('VIZ_LABEL (SPEC 0019 §4.1)', () => {
  it('has the exact labels for the 3 vizKinds', () => {
    expect(VIZ_LABEL).toEqual({
      line: 'Gráfica en tiempo real',
      gauge: 'Indicador circular',
      boolean: 'Indicador On/Off',
    });
  });
});

describe('renderWidgetCard (SPEC 0019 §4.2)', () => {
  it('line (IDE00201): panel-head with name/value/unit + .widget-chart mount (no <canvas>)', () => {
    const meta = getDisplayMeta('IDE00201')!;
    const card = renderWidgetCard(meta, 120);

    expect(card.tagName).toBe('ARTICLE');
    expect(card.classList.contains('panel')).toBe(true);
    expect(card.classList.contains('widget-card')).toBe(true);
    expect(card.getAttribute('data-widget')).toBe('IDE00201');

    expect(card.querySelector('.panel-head h3')?.textContent).toBe(meta.name);

    const valueEl = card.querySelector('.widget-value b');
    expect(valueEl?.textContent).toBe('120');
    expect(card.querySelector('.widget-value small')?.textContent).toBe(meta.unit);

    const mount = card.querySelector('.widget-chart');
    expect(mount).not.toBeNull();
    expect(mount?.getAttribute('data-did')).toBe('IDE00201');
    expect(card.querySelector('canvas')).toBeNull();
  });

  it('line with a null value shows the "—" placeholder, not a literal "null"', () => {
    const meta = getDisplayMeta('IDE00201')!;
    const card = renderWidgetCard(meta, null);
    expect(card.querySelector('.widget-value b')?.textContent).toBe('—');
  });

  it('gauge (IDE00193): panel-head with name + a .gauge-wrap body', () => {
    const meta = getDisplayMeta('IDE00193')!;
    const card = renderWidgetCard(meta, 15);

    expect(card.getAttribute('data-widget')).toBe('IDE00193');
    expect(card.querySelector('.panel-head h3')?.textContent).toBe(meta.name);
    expect(card.querySelector('.gauge-wrap')).not.toBeNull();
  });

  it('boolean (IDE00202): panel-head with name + a boolean indicator, ON when value is a nonzero number', () => {
    const meta = getDisplayMeta('IDE00202')!;
    const card = renderWidgetCard(meta, 1);

    expect(card.getAttribute('data-widget')).toBe('IDE00202');
    expect(card.querySelector('.panel-head h3')?.textContent).toBe(meta.name);
    const indicator = card.querySelector('.sensor-bitfield');
    expect(indicator?.classList.contains('sensor-bitfield--on')).toBe(true);
    expect(indicator?.textContent).toBe('ON');
  });

  it('boolean with value 0 -> OFF', () => {
    const meta = getDisplayMeta('IDE00202')!;
    const card = renderWidgetCard(meta, 0);
    expect(card.querySelector('.sensor-bitfield')?.classList.contains('sensor-bitfield--off')).toBe(true);
  });

  it('boolean with a null value (no-data) -> OFF, never throws', () => {
    const meta = getDisplayMeta('IDE00202')!;
    expect(() => renderWidgetCard(meta, null)).not.toThrow();
    const card = renderWidgetCard(meta, null);
    expect(card.querySelector('.sensor-bitfield')?.classList.contains('sensor-bitfield--off')).toBe(true);
  });
});

describe('renderEmptySlot (SPEC 0019 §4.3)', () => {
  it('is a pulsable button with the data-add-slot hook and the exact label', () => {
    const slot = renderEmptySlot();

    expect(slot.tagName).toBe('BUTTON');
    expect(slot.classList.contains('widget-card')).toBe(true);
    expect(slot.classList.contains('widget-empty')).toBe(true);
    expect(slot.hasAttribute('data-add-slot')).toBe(true);
    expect(slot.textContent).toContain('Añadir telemetría');
  });
});

describe('buildWidgetsGrid (SPEC 0019 §4.3, CA2)', () => {
  it('root is div#widgetsGrid.widgets-grid', () => {
    const grid = buildWidgetsGrid([], getDisplayMeta);
    expect(grid.id).toBe('widgetsGrid');
    expect(grid.classList.contains('widgets-grid')).toBe(true);
  });

  it('CA2: caps at 3 widget-cards even with a longer pinned array, zero empty slots left', () => {
    const grid = buildWidgetsGrid(
      ['IDE00193', 'IDE00201', 'IDE00202', 'IDE00193'],
      getDisplayMeta,
    );
    expect(grid.querySelectorAll('.widget-card[data-widget]').length).toBe(3);
    expect(grid.querySelectorAll('.widget-empty').length).toBe(0);
  });

  it('empty pinned -> 0 cards, 3 empty slots', () => {
    const grid = buildWidgetsGrid([], getDisplayMeta);
    expect(grid.querySelectorAll('.widget-card[data-widget]').length).toBe(0);
    expect(grid.querySelectorAll('.widget-empty').length).toBe(MAX_WIDGETS);
  });

  it('1 pinned -> 1 card + 2 empty slots, in order', () => {
    const grid = buildWidgetsGrid(['IDE00201'], getDisplayMeta);
    expect(grid.querySelectorAll('.widget-card[data-widget]').length).toBe(1);
    expect(grid.querySelectorAll('.widget-empty').length).toBe(2);
    expect(grid.querySelector('.widget-card[data-widget]')?.getAttribute('data-widget')).toBe(
      'IDE00201',
    );
  });

  it('DIDs without a resolvable meta are omitted (not rendered as broken cards) and their slot stays empty', () => {
    const grid = buildWidgetsGrid(['IDE99999'], getDisplayMeta);
    expect(grid.querySelectorAll('.widget-card[data-widget]').length).toBe(0);
    expect(grid.querySelectorAll('.widget-empty').length).toBe(MAX_WIDGETS);
  });
});

describe('mountLineWidget (SPEC 0019 §4.4, CA4)', () => {
  it('CA4: delegates to the injected createChart (does not draw a <canvas> by hand)', () => {
    const spy = jest.fn(() => ({ push: jest.fn(), reset: jest.fn(), destroy: jest.fn(), size: () => 0 }));
    const div = document.createElement('div');
    const meta = getDisplayMeta('IDE00201')!;

    const chart = mountLineWidget(div, meta, { createChart: spy as any });

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(div, expect.objectContaining({ label: 'Corriente N280 Compresor' }));
    expect(chart).toEqual(
      expect.objectContaining({ push: expect.any(Function), destroy: expect.any(Function) }),
    );
  });

  it('falls back to the real createChart when no deps are injected, without throwing (no uPlot in jsdom)', () => {
    const div = document.createElement('div');
    const meta = getDisplayMeta('IDE00201')!;
    expect(() => mountLineWidget(div, meta)).not.toThrow();
  });
});

describe('renderTlmModalBody (SPEC 0019 §4.5, CA6)', () => {
  const allDids = Object.keys(DISPLAY_META);

  it('titles are exact per mode', () => {
    expect(renderTlmModalBody('add', [], getDisplayMeta, allDids).title).toBe('Añadir telemetría');
    expect(renderTlmModalBody('remove', [], getDisplayMeta, allDids).title).toBe('Quitar telemetría');
    expect(renderTlmModalBody('modify', [], getDisplayMeta, allDids).title).toBe('Modificar telemetría');
  });

  describe('mode add', () => {
    it('CA6: 3/3 pinned (real default state) -> the limit message wins, list has no data-add-key rows', () => {
      const model = renderTlmModalBody(
        'add',
        ['IDE00193', 'IDE00201', 'IDE00202'],
        getDisplayMeta,
        allDids,
      );
      expect(model.sub).toBe('Límite de 3 telemetrías alcanzado. Quita una para poder añadir otra.');
      expect(model.list.querySelectorAll('[data-add-key]').length).toBe(0);
    });

    it('1/3 pinned -> the "elige" message with the count, and 2 addable rows', () => {
      const model = renderTlmModalBody('add', ['IDE00193'], getDisplayMeta, allDids);
      expect(model.sub).toBe('Elige qué telemetría anclar a la pantalla principal (1/3).');
      const rows = model.list.querySelectorAll('[data-add-key]');
      expect(rows.length).toBe(2);
      expect(Array.from(rows).map((r) => r.getAttribute('data-add-key')).sort()).toEqual([
        'IDE00201',
        'IDE00202',
      ]);
    });

    it('"all available already pinned" branch wins over "elige" when disponibles=0 but under MAX (future-catalog case)', () => {
      // Custom (smaller) universe: allDids has only 2 entries, both already pinned, and
      // pinned.length(2) < MAX_WIDGETS(3) -> exercises the 2nd branch of §4.5's add ladder.
      const model = renderTlmModalBody(
        'add',
        ['IDE00193', 'IDE00201'],
        getDisplayMeta,
        ['IDE00193', 'IDE00201'],
      );
      expect(model.sub).toBe('Ya tienes ancladas todas las telemetrías disponibles.');
      expect(model.list.querySelectorAll('[data-add-key]').length).toBe(0);
    });

    it('addable rows carry name, "category · vizLabel · unit" meta, and an Añadir button', () => {
      const model = renderTlmModalBody('add', ['IDE00193'], getDisplayMeta, allDids);
      const row = model.list.querySelector('[data-add-key="IDE00201"]')?.closest('li');
      expect(row?.classList.contains('tlm-option-row')).toBe(true);
      expect(row?.querySelector('b')?.textContent).toBe('Corriente N280 Compresor');
      expect(row?.querySelector('.tlm-option-meta')?.textContent).toBe(
        'Climatización · Gráfica en tiempo real · mA',
      );
      expect(row?.querySelector('[data-add-key]')?.textContent).toBe('Añadir');
    });
  });

  describe('mode remove', () => {
    it('0 pinned -> the "no hay" message and an empty list', () => {
      const model = renderTlmModalBody('remove', [], getDisplayMeta, allDids);
      expect(model.sub).toBe('No hay telemetrías ancladas todavía.');
      expect(model.list.querySelectorAll('[data-remove-key]').length).toBe(0);
    });

    it('3 pinned -> the "elige quitar" message and 3 removable rows with a danger button', () => {
      const model = renderTlmModalBody(
        'remove',
        ['IDE00193', 'IDE00201', 'IDE00202'],
        getDisplayMeta,
        allDids,
      );
      expect(model.sub).toBe('Elige qué telemetría quitar de la pantalla principal.');
      const rows = model.list.querySelectorAll('[data-remove-key]');
      expect(rows.length).toBe(3);
      rows.forEach((btn) => expect(btn.classList.contains('danger')).toBe(true));
    });
  });

  describe('mode modify', () => {
    it('0 pinned -> the "no hay ... modificar" message and an empty list', () => {
      const model = renderTlmModalBody('modify', [], getDisplayMeta, allDids);
      expect(model.sub).toBe('No hay telemetrías ancladas para modificar.');
      expect(model.list.querySelectorAll('[data-apply-idx]').length).toBe(0);
    });

    it('3/3 pinned (default state) -> the "cambia cualquiera" message, one row per slot with a select + Aplicar', () => {
      const pinned = ['IDE00193', 'IDE00201', 'IDE00202'];
      const model = renderTlmModalBody('modify', pinned, getDisplayMeta, allDids);
      expect(model.sub).toBe('Cambia cualquiera de tus telemetrías ancladas por otra del catálogo.');

      const rows = model.list.querySelectorAll('.tlm-option-row');
      expect(rows.length).toBe(3);

      pinned.forEach((did, idx) => {
        const select = model.list.querySelector(`select[data-idx="${idx}"]`) as HTMLSelectElement;
        expect(select).not.toBeNull();
        expect(select.classList.contains('tlm-select')).toBe(true);
        expect(select.value).toBe(did);
        // All 3 already pinned -> no disponibles -> exactly 1 option (the current one).
        expect(select.querySelectorAll('option').length).toBe(1);

        const applyBtn = model.list.querySelector(`[data-apply-idx="${idx}"]`);
        expect(applyBtn?.textContent).toBe('Aplicar');

        const row = select.closest('.tlm-option-row');
        expect(row?.querySelector('.tlm-option-meta')?.textContent).toBe(
          `Actualmente en la ranura ${idx + 1}`,
        );
      });
    });

    it('a slot with disponibles offers them as extra <option>s alongside the current DID', () => {
      // Only 1 pinned -> 2 disponibles -> the single select has 3 options.
      const model = renderTlmModalBody('modify', ['IDE00193'], getDisplayMeta, allDids);
      const select = model.list.querySelector('select[data-idx="0"]') as HTMLSelectElement;
      const values = Array.from(select.querySelectorAll('option')).map((o) => (o as HTMLOptionElement).value);
      expect(values).toEqual(['IDE00193', 'IDE00201', 'IDE00202']);
      expect(select.value).toBe('IDE00193');
    });
  });
});
