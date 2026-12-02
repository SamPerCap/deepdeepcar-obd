import {
  ALL_CATEGORY,
  PIN_LABELS,
  listCategories,
  applyFilter,
  renderFilterChips,
  pinButtonState,
  renderPinButton,
  syncPinButtons,
  renderSensorRow,
  buildSensorList,
} from '../../public/js/views/telemetry_advanced.js';
import { getDisplayMeta, MAX_WIDGETS } from '../../public/js/sensor_display_catalog.js';
import { SENSOR_CATALOG } from '../../public/js/sensor_catalog.js';

const ALL_DIDS = SENSOR_CATALOG.map((s) => s.did);

describe('ALL_CATEGORY / PIN_LABELS (SPEC 0020 §3.1)', () => {
  it('ALL_CATEGORY is the exact "show everything" sentinel', () => {
    expect(ALL_CATEGORY).toBe('Todos');
  });

  it('PIN_LABELS has the exact literal texts for the 3 button states', () => {
    expect(PIN_LABELS).toEqual({
      pinned: 'Anclado ✓',
      available: 'Anclar a inicio',
      limit: 'Límite alcanzado',
    });
  });
});

describe('listCategories (SPEC 0020 §3.2, CA2, data-driven §0.4)', () => {
  it('real catalog collapses to [Todos, Climatización] without assuming a fixed count', () => {
    expect(listCategories(ALL_DIDS, getDisplayMeta)).toEqual(['Todos', 'Climatización']);
  });

  it('dedupes categories in order of first appearance across a mixed synthetic catalog', () => {
    const table: Record<string, { category: string }> = {
      a: { category: 'A' },
      b: { category: 'A' },
      c: { category: 'B' },
    };
    const resolve = (did: string) => table[did];
    expect(listCategories(['a', 'b', 'c'], resolve as any)).toEqual(['Todos', 'A', 'B']);
  });

  it('DIDs with no resolvable meta are ignored, never break the derivation', () => {
    expect(listCategories(['x', 'y'], () => undefined)).toEqual(['Todos']);
  });

  it('an empty DID list still yields [Todos]', () => {
    expect(listCategories([], getDisplayMeta)).toEqual(['Todos']);
  });
});

describe('applyFilter (SPEC 0020 §3.2, CA2)', () => {
  function row(category: string): HTMLElement {
    const r = document.createElement('div');
    r.className = 'sensor-row';
    r.dataset.category = category;
    return r;
  }

  it('"Todos" shows every row; a specific category hides the rest; an unknown one hides all', () => {
    const list = document.createElement('div');
    const a1 = row('A');
    const a2 = row('A');
    const b = row('B');
    list.append(a1, a2, b);

    expect(applyFilter(list, ALL_CATEGORY)).toBe(3);
    expect([a1.hidden, a2.hidden, b.hidden]).toEqual([false, false, false]);

    expect(applyFilter(list, 'A')).toBe(2);
    expect([a1.hidden, a2.hidden, b.hidden]).toEqual([false, false, true]);

    expect(applyFilter(list, 'Z')).toBe(0);
    expect([a1.hidden, a2.hidden, b.hidden]).toEqual([true, true, true]);
  });

  it('applied to a real buildSensorList: the real category keeps all 3, an unknown one hides all', () => {
    const list = buildSensorList(ALL_DIDS, getDisplayMeta, []);
    expect(applyFilter(list, 'Climatización')).toBe(3);
    expect(applyFilter(list, 'Otra')).toBe(0);
  });
});

describe('renderFilterChips (SPEC 0020 §3.3)', () => {
  it('one .filter-chip per category, exactly the active one flagged with .active', () => {
    const container = renderFilterChips(['Todos', 'Climatización'], 'Todos');
    expect(container.querySelectorAll('.filter-chip').length).toBe(2);

    const todos = container.querySelector('[data-category="Todos"]') as HTMLButtonElement;
    const clima = container.querySelector('[data-category="Climatización"]') as HTMLButtonElement;
    expect(todos.classList.contains('active')).toBe(true);
    expect(clima.classList.contains('active')).toBe(false);
    expect(todos.tagName).toBe('BUTTON');
    expect(todos.type).toBe('button');
    expect(todos.textContent).toBe('Todos');
    expect(clima.textContent).toBe('Climatización');
  });

  it('activating a different category flags only that chip', () => {
    const container = renderFilterChips(['Todos', 'A', 'B'], 'B');
    expect(container.querySelector('[data-category="Todos"]')?.classList.contains('active')).toBe(false);
    expect(container.querySelector('[data-category="A"]')?.classList.contains('active')).toBe(false);
    expect(container.querySelector('[data-category="B"]')?.classList.contains('active')).toBe(true);
  });

  it('scales with an arbitrary number of categories (data-driven, no hard-coded chip count)', () => {
    const cats = ['Todos', 'A', 'B', 'C', 'D'];
    const container = renderFilterChips(cats, 'C');
    expect(container.querySelectorAll('.filter-chip').length).toBe(cats.length);
  });
});

describe('pinButtonState (SPEC 0020 §3.4, CA4)', () => {
  it('returns "pinned" when the DID is already in the pinned set', () => {
    expect(pinButtonState('IDE00193', ['IDE00193', 'IDE00201', 'IDE00202'])).toBe('pinned');
  });

  it('returns "available" when there is room left, even if the set is not full-catalog-sized', () => {
    expect(pinButtonState('IDE00193', ['IDE00201', 'IDE00202'])).toBe('available');
  });

  it('returns "limit" when the set is already at MAX_WIDGETS and the DID is not in it', () => {
    expect(pinButtonState('IDE99999', ['IDE00193', 'IDE00201', 'IDE00202'])).toBe('limit');
  });

  it('is consistent with MAX_WIDGETS (not a hard-coded 3)', () => {
    const full = Array.from({ length: MAX_WIDGETS }, (_, i) => `x${i}`);
    expect(pinButtonState('not-in-set', full)).toBe('limit');
  });
});

describe('renderPinButton (SPEC 0020 §3.4, CA4)', () => {
  it('"limit": disabled, exact label, no .pinned class', () => {
    const btn = renderPinButton('x', 'limit');
    expect(btn.tagName).toBe('BUTTON');
    expect(btn.type).toBe('button');
    expect(btn.dataset.pinKey).toBe('x');
    expect(btn.disabled).toBe(true);
    expect(btn.textContent).toBe('Límite alcanzado');
    expect(btn.classList.contains('pinned')).toBe(false);
  });

  it('"available": enabled, exact label, no .pinned class', () => {
    const btn = renderPinButton('x', 'available');
    expect(btn.disabled).toBe(false);
    expect(btn.textContent).toBe('Anclar a inicio');
    expect(btn.classList.contains('pinned')).toBe(false);
  });

  it('"pinned": enabled (allows unpinning), exact label, .pinned class present', () => {
    const btn = renderPinButton('x', 'pinned');
    expect(btn.disabled).toBe(false);
    expect(btn.textContent).toBe('Anclado ✓');
    expect(btn.classList.contains('pinned')).toBe(true);
    expect(btn.classList.contains('sensor-pin-btn')).toBe(true);
  });
});

describe('syncPinButtons (SPEC 0020 §3.4, CA4)', () => {
  it('recalculates every [data-pin-key] button in-place, without recreating the DOM nodes', () => {
    const container = document.createElement('div');
    const btnPinned = renderPinButton('a', 'pinned');
    const btnAvail1 = renderPinButton('b', 'available');
    const btnAvail2 = renderPinButton('c', 'available');
    const btnAvail3 = renderPinButton('d', 'available');
    container.append(btnPinned, btnAvail1, btnAvail2, btnAvail3);

    // Pin b and c too, reaching MAX_WIDGETS (3): a/b/c pinned, d has no room left.
    syncPinButtons(container, ['a', 'b', 'c']);

    expect(container.contains(btnPinned)).toBe(true); // same node, not replaced
    expect(btnPinned.classList.contains('pinned')).toBe(true);
    expect(btnPinned.textContent).toBe('Anclado ✓');
    expect(btnPinned.disabled).toBe(false);

    expect(btnAvail1.classList.contains('pinned')).toBe(true);
    expect(btnAvail1.textContent).toBe('Anclado ✓');
    expect(btnAvail1.disabled).toBe(false);

    expect(btnAvail2.classList.contains('pinned')).toBe(true);
    expect(btnAvail2.textContent).toBe('Anclado ✓');

    expect(btnAvail3.classList.contains('pinned')).toBe(false);
    expect(btnAvail3.textContent).toBe('Límite alcanzado');
    expect(btnAvail3.disabled).toBe(true);
  });

  it('unpinning frees a slot: a previously "limit" button becomes "available"', () => {
    const container = document.createElement('div');
    const btnA = renderPinButton('a', 'pinned');
    const btnB = renderPinButton('b', 'pinned');
    const btnC = renderPinButton('c', 'pinned');
    const btnD = renderPinButton('d', 'limit');
    container.append(btnA, btnB, btnC, btnD);

    syncPinButtons(container, ['a', 'b']); // c got unpinned

    expect(btnC.classList.contains('pinned')).toBe(false);
    expect(btnC.textContent).toBe('Anclar a inicio');
    expect(btnC.disabled).toBe(false);

    expect(btnD.classList.contains('pinned')).toBe(false);
    expect(btnD.textContent).toBe('Anclar a inicio');
    expect(btnD.disabled).toBe(false);
  });
});

describe('renderSensorRow (SPEC 0020 §3.5, CA1) — reuses 0019 viz, no reimplementation', () => {
  it('line (IDE00201): .sensor-row shell + .widget-chart mount + expand button, no gauge/boolean markup', () => {
    const meta = getDisplayMeta('IDE00201')!;
    const row = renderSensorRow(meta, 120, []);

    expect(row.classList.contains('sensor-row')).toBe(true);
    expect(row.dataset.did).toBe('IDE00201');
    expect(row.dataset.category).toBe('Climatización');
    expect(row.querySelector('.sensor-category-tag')?.textContent).toBe('Climatización');
    expect(row.querySelector('.sensor-info h3')?.textContent).toBe(meta.name);

    const mount = row.querySelector('.widget-chart');
    expect(mount).not.toBeNull();
    expect(mount?.getAttribute('data-did')).toBe('IDE00201');
    expect(row.querySelector('canvas')).toBeNull();

    const expandBtn = row.querySelector('.sensor-expand-btn') as HTMLButtonElement;
    expect(expandBtn).not.toBeNull();
    expect(expandBtn.getAttribute('data-expand-key')).toBe('IDE00201');
    expect(expandBtn.getAttribute('aria-label')).toBe('Ampliar');
    expect(expandBtn.type).toBe('button');

    expect(row.querySelector('.gauge-wrap')).toBeNull();
    expect(row.querySelector('.sensor-bitfield')).toBeNull();

    const valueNum = row.querySelector('.sensor-value-num');
    expect(valueNum?.querySelector('b')?.textContent).toBe('120');
    expect(valueNum?.querySelector('small')?.textContent).toBe(meta.unit);

    const pinBtn = row.querySelector('[data-pin-key]');
    expect(pinBtn?.textContent).toBe('Anclar a inicio');
  });

  it('line with a null value shows "—", never the literal "null"', () => {
    const meta = getDisplayMeta('IDE00201')!;
    const row = renderSensorRow(meta, null, []);
    expect(row.querySelector('.sensor-value-num b')?.textContent).toBe('—');
  });

  it('gauge (IDE00193): .gauge-wrap body, no chart/expand-button/boolean markup, pin state reflects pinned array', () => {
    const meta = getDisplayMeta('IDE00193')!;
    const row = renderSensorRow(meta, 15, ['IDE00193']);

    expect(row.dataset.did).toBe('IDE00193');
    expect(row.querySelector('.gauge-wrap')).not.toBeNull();
    expect(row.querySelector('.widget-chart')).toBeNull();
    expect(row.querySelector('.sensor-expand-btn')).toBeNull();
    expect(row.querySelector('.sensor-bitfield')).toBeNull();

    const valueNum = row.querySelector('.sensor-value-num');
    expect(valueNum?.querySelector('small')?.textContent).toBe(meta.unit);

    const pinBtn = row.querySelector('[data-pin-key]');
    expect(pinBtn?.classList.contains('pinned')).toBe(true);
    expect(pinBtn?.textContent).toBe('Anclado ✓');
  });

  it('boolean (IDE00202): .sensor-bitfield body, no chart/gauge/expand-button, value cell has no unit', () => {
    const meta = getDisplayMeta('IDE00202')!;
    const row = renderSensorRow(meta, 1, []);

    expect(row.querySelector('.sensor-bitfield')).not.toBeNull();
    expect(row.querySelector('.widget-chart')).toBeNull();
    expect(row.querySelector('.gauge-wrap')).toBeNull();
    expect(row.querySelector('.sensor-expand-btn')).toBeNull();

    const valueNum = row.querySelector('.sensor-value-num');
    expect(valueNum?.querySelector('b')?.textContent).toBe('—');
    expect(valueNum?.querySelector('small')).toBeNull();
  });

  it('boolean ON/OFF follows the same "nonzero number" rule as the Home widget (value=0 -> OFF)', () => {
    const meta = getDisplayMeta('IDE00202')!;
    expect(renderSensorRow(meta, 0, []).querySelector('.sensor-bitfield')?.classList.contains('sensor-bitfield--off')).toBe(true);
    expect(renderSensorRow(meta, 5, []).querySelector('.sensor-bitfield')?.classList.contains('sensor-bitfield--on')).toBe(true);
    expect(renderSensorRow(meta, null, []).querySelector('.sensor-bitfield')?.classList.contains('sensor-bitfield--off')).toBe(true);
  });
});

describe('buildSensorList (SPEC 0020 §3.5, CA1)', () => {
  it('the container carries id=adv-sensor-list / class=sensor-list (JSDoc contract)', () => {
    const list = buildSensorList([], getDisplayMeta, []);
    expect(list.id).toBe('adv-sensor-list');
    expect(list.classList.contains('sensor-list')).toBe(true);
  });

  it('CA1 oracle: one row per catalog DID, correct viz per row, pin state reflects the pinned array', () => {
    const list = buildSensorList(ALL_DIDS, getDisplayMeta, ['IDE00193']);

    const rows = list.querySelectorAll('.sensor-row');
    expect(rows.length).toBe(3);
    rows.forEach((r) => expect((r as HTMLElement).dataset.category).toBe('Climatización'));

    const rowLine = list.querySelector('.sensor-row[data-did="IDE00201"]')!;
    expect(rowLine.querySelector('.widget-chart')).not.toBeNull();
    expect(rowLine.querySelector('[data-expand-key]')).not.toBeNull();
    expect(rowLine.querySelector('[data-pin-key]')?.textContent).toBe('Anclar a inicio');

    const rowGauge = list.querySelector('.sensor-row[data-did="IDE00193"]')!;
    expect(rowGauge.querySelector('.gauge-wrap')).not.toBeNull();
    expect(rowGauge.querySelector('[data-pin-key]')?.textContent).toBe('Anclado ✓');

    const rowBool = list.querySelector('.sensor-row[data-did="IDE00202"]')!;
    expect(rowBool.querySelector('.sensor-bitfield')).not.toBeNull();
    expect(rowBool.querySelector('[data-pin-key]')?.textContent).toBe('Anclar a inicio');
  });

  it('DIDs without a resolvable meta are omitted, not rendered as broken rows (OCP)', () => {
    const list = buildSensorList(['IDE99999', 'IDE00201'], getDisplayMeta, []);
    expect(list.querySelectorAll('.sensor-row').length).toBe(1);
    expect(list.querySelector('.sensor-row')?.getAttribute('data-did')).toBe('IDE00201');
  });

  it('an empty DID list yields zero rows, never throws', () => {
    expect(() => buildSensorList([], getDisplayMeta, [])).not.toThrow();
    expect(buildSensorList([], getDisplayMeta, []).querySelectorAll('.sensor-row').length).toBe(0);
  });
});
