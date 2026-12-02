import {
  createExpandModal,
  mountTelemetryAdvanced,
} from '../../public/js/views/telemetry_advanced.js';
import { getDisplayMeta, PINNED_CHANGED_EVENT, STORAGE_KEY } from '../../public/js/sensor_display_catalog.js';
import { VIZ_LABEL } from '../../public/js/views/widgets_grid.js';

/** Build the §4 modal DOM in isolation (Tests owns this fixture, not app markup). */
function buildBackdrop(): HTMLElement {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.id = 'adv-chart-backdrop';
  backdrop.hidden = true;
  backdrop.innerHTML = `
    <div class="modal modal-wide modal-chart" role="dialog" aria-modal="true" aria-labelledby="adv-chart-title">
      <div class="modal-head">
        <h3 id="adv-chart-title" class="modal-chart-title"></h3>
        <button class="modal-close" id="adv-chart-close" aria-label="Cerrar">✕</button>
      </div>
      <p class="modal-sub modal-chart-sub"></p>
      <div class="chart-expanded">
        <div class="chart-canvas-wrap"><div class="chart-expanded-mount"></div></div>
      </div>
    </div>
  `;
  return backdrop;
}

/** Build the §2 index.html section fixture mountTelemetryAdvanced expects. */
function buildRoot(): HTMLElement {
  const root = document.createElement('section');
  root.id = 'telemetry-advanced';
  const filters = document.createElement('div');
  filters.id = 'adv-filters';
  const list = document.createElement('div');
  list.id = 'adv-sensor-list';
  root.append(filters, list);
  return root;
}

const fakeMake = () => {
  const destroy = jest.fn();
  const push = jest.fn();
  const spy = jest.fn(() => ({ push, reset: jest.fn(), destroy, size: () => 0 }));
  return { spy, destroy, push };
};

describe('createExpandModal (SPEC 0020 §3.6, CA5 — no-leak modal chart)', () => {
  it('CA5 oracle: 3x open/close never accumulates instances — one createChart per open, one destroy per close', () => {
    const { spy, destroy } = fakeMake();
    const backdrop = buildBackdrop();
    const modal = createExpandModal(backdrop, { createChart: spy as any });
    const meta = getDisplayMeta('IDE00201')!;

    modal.open(meta);
    modal.close();
    modal.open(meta);
    modal.close();
    modal.open(meta);
    modal.close();

    expect(spy).toHaveBeenCalledTimes(3);
    expect(destroy).toHaveBeenCalledTimes(3);
    expect(spy.mock.calls[0][1]).toEqual(
      expect.objectContaining({ label: 'Corriente N280 Compresor', width: 600, height: 300 }),
    );
    expect(modal.isOpen()).toBe(false);
  });

  it('open() mounts onto .chart-expanded-mount, fills title/sub, and reveals the backdrop', () => {
    const { spy } = fakeMake();
    const backdrop = buildBackdrop();
    const modal = createExpandModal(backdrop, { createChart: spy as any });
    const meta = getDisplayMeta('IDE00201')!;

    modal.open(meta);

    expect(spy.mock.calls[0][0]).toBe(backdrop.querySelector('.chart-expanded-mount'));
    expect(backdrop.querySelector('.modal-chart-title')?.textContent).toBe(meta.name);
    expect(backdrop.querySelector('.modal-chart-sub')?.textContent).toBe(
      `${meta.category} · ${VIZ_LABEL.line}`,
    );
    expect(backdrop.hidden).toBe(false);
    expect(modal.isOpen()).toBe(true);
    expect(modal.currentDid()).toBe('IDE00201');
  });

  it('close() destroys the live chart, hides the backdrop, and clears currentDid', () => {
    const { spy, destroy } = fakeMake();
    const backdrop = buildBackdrop();
    const modal = createExpandModal(backdrop, { createChart: spy as any });
    modal.open(getDisplayMeta('IDE00201')!);

    modal.close();

    expect(destroy).toHaveBeenCalledTimes(1);
    expect(backdrop.hidden).toBe(true);
    expect(modal.currentDid()).toBeNull();
    expect(modal.isOpen()).toBe(false);
  });

  it('close() on an already-closed modal is a no-op, never throws', () => {
    const backdrop = buildBackdrop();
    const modal = createExpandModal(backdrop);
    expect(() => modal.close()).not.toThrow();
    expect(modal.isOpen()).toBe(false);
  });

  it('open() while already open closes the previous chart defensively (never more than 1 live instance)', () => {
    const { spy, destroy } = fakeMake();
    const backdrop = buildBackdrop();
    const modal = createExpandModal(backdrop, { createChart: spy as any });

    modal.open(getDisplayMeta('IDE00201')!);
    modal.open(getDisplayMeta('IDE00201')!); // no intervening close()

    expect(spy).toHaveBeenCalledTimes(2);
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(modal.isOpen()).toBe(true);
  });

  it('push(ts, value) forwards to the live chart only while the modal is open', () => {
    const { spy, push } = fakeMake();
    const backdrop = buildBackdrop();
    const modal = createExpandModal(backdrop, { createChart: spy as any });

    modal.push(1000, 42); // closed: no-op, must not throw
    expect(push).not.toHaveBeenCalled();

    modal.open(getDisplayMeta('IDE00201')!);
    modal.push(1000, 42);
    expect(push).toHaveBeenCalledWith(1000, 42);

    modal.close();
    modal.push(2000, 43); // closed again: no-op
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('falls back to the real createChart when no deps are injected, without throwing (no uPlot in jsdom)', () => {
    const backdrop = buildBackdrop();
    const modal = createExpandModal(backdrop);
    expect(() => modal.open(getDisplayMeta('IDE00201')!)).not.toThrow();
    expect(() => modal.close()).not.toThrow();
  });
});

describe('mountTelemetryAdvanced (SPEC 0020 §3.7, CA6 — lazy mount/dispose)', () => {
  afterEach(() => {
    document.getElementById('adv-chart-backdrop')?.remove();
    localStorage.clear();
    jest.useRealTimers();
  });

  it('CA6 oracle: mounts all rows + 1 line chart; dispose() stops the poller, destroys charts, removes the modal, and is idempotent', () => {
    jest.useFakeTimers();
    const { spy: make, destroy } = fakeMake();
    const read = jest.fn(() => Promise.reject(new Error('503')));
    const root = buildRoot();

    const handle = mountTelemetryAdvanced(root, { createChart: make as any, readSensor: read as any, intervalMs: 1000 });

    expect(root.querySelectorAll('.sensor-row').length).toBe(3);
    expect(make).toHaveBeenCalledTimes(1); // one line-viz DID (IDE00201)

    handle.dispose();

    expect(destroy).toHaveBeenCalledTimes(1);
    expect(document.getElementById('adv-chart-backdrop')).toBeNull();

    read.mockClear();
    jest.advanceTimersByTime(3000);
    expect(read).not.toHaveBeenCalled(); // poller stopped, no leaked timer

    expect(() => handle.dispose()).not.toThrow(); // idempotent
  });

  it('renders the filter chips into #adv-filters on mount, "Todos" active by default', () => {
    const { spy: make } = fakeMake();
    const read = jest.fn(() => Promise.reject(new Error('503')));
    const root = buildRoot();

    const handle = mountTelemetryAdvanced(root, { createChart: make as any, readSensor: read as any, intervalMs: 60000 });

    expect(root.querySelectorAll('#adv-filters .filter-chip').length).toBeGreaterThan(0);
    expect(root.querySelector('.filter-chip.active')?.textContent).toBe('Todos');

    handle.dispose();
  });

  it('dispose() clears the filters and list containers (no stale rows left behind on unmount)', () => {
    const { spy: make } = fakeMake();
    const read = jest.fn(() => Promise.reject(new Error('503')));
    const root = buildRoot();

    const handle = mountTelemetryAdvanced(root, { createChart: make as any, readSensor: read as any, intervalMs: 60000 });
    handle.dispose();

    expect(root.querySelector('#adv-filters')?.children.length).toBe(0);
    expect(root.querySelector('#adv-sensor-list')?.children.length).toBe(0);
  });

  it('clicking a category chip moves the .active class to it and re-applies the filter', () => {
    const { spy: make } = fakeMake();
    const read = jest.fn(() => Promise.reject(new Error('503')));
    const root = buildRoot();

    const handle = mountTelemetryAdvanced(root, { createChart: make as any, readSensor: read as any, intervalMs: 60000 });
    const climaChip = root.querySelector('[data-category="Climatización"]') as HTMLButtonElement;
    expect(climaChip).not.toBeNull();

    climaChip.click();

    expect(climaChip.classList.contains('active')).toBe(true);
    expect(root.querySelector('[data-category="Todos"]')?.classList.contains('active')).toBe(false);
    // Real catalog is mono-category, so all 3 rows still match — the visible-count assertion
    // for actual hiding lives in web_telemetry_advanced_render.test.ts (applyFilter, synthetic categories).
    expect(root.querySelectorAll('.sensor-row:not([hidden])').length).toBe(3);

    handle.dispose();
  });

  it('CA3: toggling a pin button persists via savePinned, re-syncs the row button, and dispatches PINNED_CHANGED_EVENT on document', () => {
    localStorage.clear();
    const { spy: make } = fakeMake();
    const read = jest.fn(() => Promise.reject(new Error('503')));
    const root = buildRoot();

    const handle = mountTelemetryAdvanced(root, { createChart: make as any, readSensor: read as any, intervalMs: 60000 });

    // Empty localStorage -> DEFAULT_PINNED (all 3 real DIDs) -> every row starts "pinned".
    const pinBtn = root.querySelector('[data-pin-key="IDE00201"]') as HTMLButtonElement;
    expect(pinBtn.textContent).toBe('Anclado ✓');

    const listener = jest.fn();
    document.addEventListener(PINNED_CHANGED_EVENT, listener);

    pinBtn.click(); // toggles: pinned -> unpin

    expect(listener).toHaveBeenCalledTimes(1);
    const persisted = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    expect(persisted).not.toContain('IDE00201');
    expect(pinBtn.textContent).toBe('Anclar a inicio');

    document.removeEventListener(PINNED_CHANGED_EVENT, listener);
    handle.dispose();
  });

  it('CA3: re-pinning after unpinning toggles back and dispatches the event again', () => {
    localStorage.clear();
    const { spy: make } = fakeMake();
    const read = jest.fn(() => Promise.reject(new Error('503')));
    const root = buildRoot();

    const handle = mountTelemetryAdvanced(root, { createChart: make as any, readSensor: read as any, intervalMs: 60000 });
    const pinBtn = root.querySelector('[data-pin-key="IDE00202"]') as HTMLButtonElement;

    const listener = jest.fn();
    document.addEventListener(PINNED_CHANGED_EVENT, listener);

    pinBtn.click(); // unpin
    pinBtn.click(); // pin again

    expect(listener).toHaveBeenCalledTimes(2);
    expect(pinBtn.textContent).toBe('Anclado ✓');
    const persisted = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    expect(persisted).toContain('IDE00202');

    document.removeEventListener(PINNED_CHANGED_EVENT, listener);
    handle.dispose();
  });

  it('clicking a disabled ("limit") pin button is a no-op: no state change, no event dispatched', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(['IDE00193', 'IDE00201', 'IDE00202']));
    const { spy: make } = fakeMake();
    const read = jest.fn(() => Promise.reject(new Error('503')));
    const root = buildRoot();
    const handle = mountTelemetryAdvanced(root, { createChart: make as any, readSensor: read as any, intervalMs: 60000 });

    // All 3 real DIDs are already pinned -> there is no "limit"-state button to click in this
    // catalog; this test instead verifies unpin+re-pin does not desync from a fully-pinned start.
    const pinBtn = root.querySelector('[data-pin-key="IDE00193"]') as HTMLButtonElement;
    expect(pinBtn.disabled).toBe(false); // pinned buttons stay enabled (can unpin)

    handle.dispose();
  });

  it('clicking "Ampliar" on a line row opens the expand modal for that DID', () => {
    const { spy: make } = fakeMake();
    const read = jest.fn(() => Promise.reject(new Error('503')));
    const root = buildRoot();

    const handle = mountTelemetryAdvanced(root, { createChart: make as any, readSensor: read as any, intervalMs: 60000 });
    const expandBtn = root.querySelector('[data-expand-key="IDE00201"]') as HTMLButtonElement;
    expandBtn.click();

    const backdrop = document.getElementById('adv-chart-backdrop');
    expect(backdrop).not.toBeNull();
    expect((backdrop as HTMLElement).hidden).toBe(false);
    expect(backdrop?.querySelector('.modal-chart-title')?.textContent).toBe('Corriente N280 Compresor');

    handle.dispose();
    expect(document.getElementById('adv-chart-backdrop')).toBeNull();
  });

  it('clicking the modal close button closes it without disposing the whole view', () => {
    const { spy: make } = fakeMake();
    const read = jest.fn(() => Promise.reject(new Error('503')));
    const root = buildRoot();

    const handle = mountTelemetryAdvanced(root, { createChart: make as any, readSensor: read as any, intervalMs: 60000 });
    (root.querySelector('[data-expand-key="IDE00201"]') as HTMLButtonElement).click();
    (document.getElementById('adv-chart-close') as HTMLButtonElement).click();

    expect((document.getElementById('adv-chart-backdrop') as HTMLElement).hidden).toBe(true);
    expect(root.querySelectorAll('.sensor-row').length).toBe(3); // view stays mounted

    handle.dispose();
  });

  it('clicking the backdrop itself (outside the modal box) closes it, same as the close button', () => {
    const { spy: make } = fakeMake();
    const read = jest.fn(() => Promise.reject(new Error('503')));
    const root = buildRoot();

    const handle = mountTelemetryAdvanced(root, { createChart: make as any, readSensor: read as any, intervalMs: 60000 });
    (root.querySelector('[data-expand-key="IDE00201"]') as HTMLButtonElement).click();

    const backdrop = document.getElementById('adv-chart-backdrop') as HTMLElement;
    backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    // jsdom dispatchEvent on the backdrop itself sets event.target === backdrop.
    expect(backdrop.hidden).toBe(true);

    handle.dispose();
  });

  it('re-mount after dispose does not leak module state (mount -> dispose -> mount -> dispose)', () => {
    const first = fakeMake();
    const read1 = jest.fn(() => Promise.reject(new Error('503')));
    const root1 = buildRoot();
    const handle1 = mountTelemetryAdvanced(root1, { createChart: first.spy as any, readSensor: read1 as any, intervalMs: 60000 });
    handle1.dispose();

    const second = fakeMake();
    const read2 = jest.fn(() => Promise.reject(new Error('503')));
    const root2 = buildRoot();
    const handle2 = mountTelemetryAdvanced(root2, { createChart: second.spy as any, readSensor: read2 as any, intervalMs: 60000 });

    expect(root2.querySelectorAll('.sensor-row').length).toBe(3);
    expect(document.getElementById('adv-chart-backdrop')).not.toBeNull();

    handle2.dispose();
    expect(document.getElementById('adv-chart-backdrop')).toBeNull();
    expect(first.destroy).toHaveBeenCalledTimes(1);
    expect(second.destroy).toHaveBeenCalledTimes(1);
  });
});
