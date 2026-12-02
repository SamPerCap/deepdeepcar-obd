import { toSensorViewModel, renderSensorCard } from '../../public/js/views/dashboard.js';
import { SENSOR_CATALOG, getSensor } from '../../public/js/sensor_catalog.js';

describe('sensor_catalog.js (SPEC 0014, CA1)', () => {
  it('has exactly 3 entries with the exact DIDs and kinds', () => {
    expect(SENSOR_CATALOG).toHaveLength(3);
    expect(SENSOR_CATALOG.map((s) => s.did)).toEqual(['IDE00193', 'IDE00201', 'IDE00202']);
    expect(SENSOR_CATALOG.map((s) => s.kind)).toEqual(['LINEAR', 'LINEAR', 'BITFIELD']);
  });
});

describe('toSensorViewModel (SPEC 0014, CA1)', () => {
  it('maps a LINEAR ok reading with fraction inside range', () => {
    const entry = getSensor('IDE00193')!;
    const dto = { did: 'IDE00193', value: 10, unit: 'bar', withinRange: true, range: [5, 16] as [number, number] };

    const vm = toSensorViewModel(entry, dto);

    expect(vm.status).toBe('ok');
    expect(vm.value).toBe(10);
    expect(vm.unit).toBe('bar');
    expect(vm.range).toEqual([5, 16]);
    expect(vm.withinRange).toBe(true);
    expect(vm.on).toBeNull();
    expect(vm.fraction).toBeCloseTo(0.4545, 3);
    expect(vm.message).toBeNull();
  });

  it('clamps fraction to 0 when value is below the range minimum', () => {
    const entry = getSensor('IDE00193')!;
    const dto = { did: 'IDE00193', value: 0, unit: 'bar', withinRange: false, range: [5, 16] as [number, number] };

    const vm = toSensorViewModel(entry, dto);

    expect(vm.fraction).toBe(0);
  });

  it('clamps fraction to 1 when value is above the range maximum', () => {
    const entry = getSensor('IDE00193')!;
    const dto = { did: 'IDE00193', value: 99, unit: 'bar', withinRange: false, range: [5, 16] as [number, number] };

    const vm = toSensorViewModel(entry, dto);

    expect(vm.fraction).toBe(1);
  });

  it('LINEAR out-of-range reading is still status ok, with withinRange false', () => {
    const entry = getSensor('IDE00193')!;
    const dto = { did: 'IDE00193', value: 20, unit: 'bar', withinRange: false, range: [5, 16] as [number, number] };

    const vm = toSensorViewModel(entry, dto);

    expect(vm.status).toBe('ok');
    expect(vm.withinRange).toBe(false);
  });

  it('maps a BITFIELD "on" reading', () => {
    const entry = getSensor('IDE00202')!;
    const dto = { did: 'IDE00202', value: 1, unit: 'boolean', withinRange: true, range: [0, 1] as [number, number] };

    const vm = toSensorViewModel(entry, dto);

    expect(vm.on).toBe(true);
    expect(vm.value).toBe(1);
    expect(vm.range).toBeNull();
    expect(vm.fraction).toBeNull();
    expect(vm.status).toBe('ok');
  });

  it('maps a BITFIELD "off" reading', () => {
    const entry = getSensor('IDE00202')!;
    const dto = { did: 'IDE00202', value: 0, unit: 'boolean', withinRange: true, range: [0, 1] as [number, number] };

    const vm = toSensorViewModel(entry, dto);

    expect(vm.on).toBe(false);
  });

  it('degraded: null reading -> nodata / "Sin datos" with all numeric fields null', () => {
    const entry = getSensor('IDE00193')!;

    const vm = toSensorViewModel(entry, null);

    expect(vm.status).toBe('nodata');
    expect(vm.message).toBe('Sin datos');
    expect(vm.value).toBeNull();
    expect(vm.range).toBeNull();
    expect(vm.withinRange).toBeNull();
    expect(vm.fraction).toBeNull();
    expect(vm.on).toBeNull();
    expect(vm.unit).toBe(entry.unit);
    expect(vm.did).toBe(entry.did);
    expect(vm.name).toBe(entry.name);
    expect(vm.kind).toBe(entry.kind);
  });

  it('degraded: 503 error -> nodata / "Backend no disponible"', () => {
    const entry = getSensor('IDE00193')!;
    const err = Object.assign(new Error('x'), { status: 503 });

    const vm = toSensorViewModel(entry, err);

    expect(vm.status).toBe('nodata');
    expect(vm.message).toBe('Backend no disponible');
    expect(vm.value).toBeNull();
  });

  it('degraded: other error -> error / "Error de lectura"', () => {
    const entry = getSensor('IDE00193')!;
    const err = new Error('boom');

    const vm = toSensorViewModel(entry, err);

    expect(vm.status).toBe('error');
    expect(vm.message).toBe('Error de lectura');
    expect(vm.value).toBeNull();
  });
});

describe('renderSensorCard (SPEC 0014, CA1)', () => {
  it('renders a LINEAR ok card with gauge --in and chart mount', () => {
    const entry = getSensor('IDE00193')!;
    const dto = { did: 'IDE00193', value: 10, unit: 'bar', withinRange: true, range: [5, 16] as [number, number] };
    const vm = toSensorViewModel(entry, dto);

    const root = renderSensorCard(vm);

    expect(root.className).toContain('sensor-card');
    expect(root.className).toContain('sensor-card--linear');
    expect(root.dataset.did).toBe('IDE00193');
    expect(root.dataset.status).toBe('ok');
    expect(root.querySelector('.sensor-card__name')?.textContent).toBe(entry.name);
    expect(root.querySelector('.sensor-card__value')?.textContent).toBe('10 bar');

    const gauge = root.querySelector('.sensor-gauge');
    expect(gauge).not.toBeNull();
    expect(gauge?.className).toContain('sensor-gauge--in');
    expect(gauge?.getAttribute('data-fraction')).toBe(String(vm.fraction));

    const fill = root.querySelector('.sensor-gauge__fill') as HTMLElement;
    expect(fill.style.width).toBe('45%');

    const chart = root.querySelector('.sensor-chart[data-did="IDE00193"]');
    expect(chart).not.toBeNull();
  });

  it('renders a LINEAR out-of-range card with gauge --out', () => {
    const entry = getSensor('IDE00193')!;
    const dto = { did: 'IDE00193', value: 20, unit: 'bar', withinRange: false, range: [5, 16] as [number, number] };
    const vm = toSensorViewModel(entry, dto);

    const root = renderSensorCard(vm);

    const gauge = root.querySelector('.sensor-gauge');
    expect(gauge?.className).toContain('sensor-gauge--out');
  });

  it('renders a BITFIELD "on" card with no gauge/chart', () => {
    const entry = getSensor('IDE00202')!;
    const dto = { did: 'IDE00202', value: 1, unit: 'boolean', withinRange: true, range: [0, 1] as [number, number] };
    const vm = toSensorViewModel(entry, dto);

    const root = renderSensorCard(vm);

    expect(root.className).toContain('sensor-card--bitfield');
    const bitfield = root.querySelector('.sensor-bitfield.sensor-bitfield--on');
    expect(bitfield).not.toBeNull();
    expect(bitfield?.getAttribute('data-on')).toBe('true');
    expect(bitfield?.textContent).toBe('ON');

    expect(root.querySelector('.sensor-gauge')).toBeNull();
    expect(root.querySelector('.sensor-chart')).toBeNull();
  });

  it('renders a degraded card with the message and no data elements', () => {
    const entry = getSensor('IDE00193')!;
    const vm = toSensorViewModel(entry, null);

    const root = renderSensorCard(vm);

    expect(root.dataset.status).toBe('nodata');
    const degraded = root.querySelector('.sensor-card__degraded');
    expect(degraded?.textContent).toBe(vm.message);

    expect(root.querySelector('.sensor-card__value')).toBeNull();
    expect(root.querySelector('.sensor-gauge')).toBeNull();
    expect(root.querySelector('.sensor-chart')).toBeNull();
    expect(root.querySelector('.sensor-bitfield')).toBeNull();
  });
});
