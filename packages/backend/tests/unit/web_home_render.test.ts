import {
  renderVehicleCard,
  renderConnectionStatus,
  isAnyConnected,
  renderSensorMenu,
  renderVehicle3dSlot,
  renderHero,
  HEALTH_CARDS,
  renderHealthCard,
  renderHealthCards,
  connectButtonLabel,
  renderQuickActions,
  renderAlertsPanel,
  pickActiveDeviceId,
  connectActiveDevice,
} from '../../public/js/views/home.js';
import { VEHICLE_INFO } from '../../public/js/vehicle_info.js';
import { SENSOR_CATALOG } from '../../public/js/sensor_catalog.js';

const dev = (over: Record<string, unknown> = {}): any => ({
  id: 'd1',
  address: 'AA:BB',
  name: 'Vgate',
  status: 'connected',
  lastConnected: null,
  isFavorite: false,
  ...over,
});

describe('vehicle_info.js (SPEC 0015, D1)', () => {
  it('exports the exact VEHICLE_INFO shape', () => {
    expect(VEHICLE_INFO.make).toBe('Seat');
    expect(VEHICLE_INFO.model).toBe('Ibiza 6F');
    expect(VEHICLE_INFO.platform).toBe('MQB A0');
  });
});

describe('renderVehicleCard (SPEC 0015, RF1)', () => {
  it('builds the vehicle card with make/model/platform and title', () => {
    const card = renderVehicleCard(VEHICLE_INFO);

    expect(card).toBeInstanceOf(HTMLElement);
    expect(card.classList.contains('vehicle-card')).toBe(true);
    expect(card.querySelector('.vehicle-card__title')?.textContent).toBe('Información del vehículo');
    expect(card.querySelector('.vehicle-card__make')?.textContent).toBe(VEHICLE_INFO.make);
    expect(card.querySelector('.vehicle-card__model')?.textContent).toBe(VEHICLE_INFO.model);
    expect(card.querySelector('.vehicle-card__platform')?.textContent).toBe(VEHICLE_INFO.platform);
  });
});

describe('renderSensorMenu (SPEC 0015, CA2)', () => {
  it('root is ul.sensor-menu with 3 items for the real catalog', () => {
    const menu = renderSensorMenu(SENSOR_CATALOG);

    expect(menu.tagName).toBe('UL');
    expect(menu.classList.contains('sensor-menu')).toBe(true);
    expect(menu.querySelectorAll('.sensor-menu__item').length).toBe(3);
  });

  it('items carry data-did in catalog order', () => {
    const menu = renderSensorMenu(SENSOR_CATALOG);
    const items = Array.from(menu.querySelectorAll('.sensor-menu__item'));
    expect(items.map((i) => i.getAttribute('data-did'))).toEqual(['IDE00193', 'IDE00201', 'IDE00202']);
  });

  it('each item exposes name and unit (checked for the first entry)', () => {
    const menu = renderSensorMenu(SENSOR_CATALOG);
    const first = menu.querySelectorAll('.sensor-menu__item')[0];
    expect(first.querySelector('.sensor-menu__name')?.textContent).toBe('Presión Refrigerante HVAC');
    expect(first.querySelector('.sensor-menu__unit')?.textContent).toBe('bar');
  });

  it('empty catalog renders an empty ul.sensor-menu with no items and does not throw', () => {
    expect(() => renderSensorMenu([])).not.toThrow();
    const menu = renderSensorMenu([]);
    expect(menu.tagName).toBe('UL');
    expect(menu.classList.contains('sensor-menu')).toBe(true);
    expect(menu.querySelectorAll('.sensor-menu__item').length).toBe(0);
  });
});

describe('renderVehicle3dSlot (SPEC 0015, RF6 / CA2c)', () => {
  it('has the frozen id/class and a fallback label with the exact copy', () => {
    const slot = renderVehicle3dSlot();

    expect(slot.id).toBe('vehicle-3d-slot');
    expect(slot.classList.contains('vehicle-3d-slot')).toBe(true);

    const fallback = slot.querySelector('.vehicle-3d-slot__fallback');
    expect(fallback).not.toBeNull();

    const label = fallback?.querySelector('.vehicle-3d-slot__label');
    expect(label?.textContent).toBe('Modelo 3D — próximamente');
  });
});

describe('isAnyConnected (SPEC 0015, RF2 helper)', () => {
  it('returns true when at least one device is connected', () => {
    expect(isAnyConnected([dev({ status: 'connected' })])).toBe(true);
  });

  it('returns false when no device is connected', () => {
    expect(isAnyConnected([dev({ status: 'disconnected' })])).toBe(false);
  });

  it('returns false for an empty array', () => {
    expect(isAnyConnected([])).toBe(false);
  });

  it('returns false for null without throwing', () => {
    expect(() => isAnyConnected(null as any)).not.toThrow();
    expect(isAnyConnected(null as any)).toBe(false);
  });
});

describe('renderConnectionStatus (SPEC 0015, CA4)', () => {
  it('renders Conectado when at least one device is connected', () => {
    const el = renderConnectionStatus([dev({ status: 'connected' }), dev({ status: 'disconnected' })]);

    expect(el.textContent).toBe('Conectado');
    expect(el.className.includes('home-connection--connected')).toBe(true);
    expect(el.className.includes('home-connection')).toBe(true);
    expect(el.id).toBe('home-connection');
    expect(el.getAttribute('role')).toBe('status');
  });

  it('renders Desconectado when no device is connected', () => {
    const el = renderConnectionStatus([dev({ status: 'disconnected' })]);

    expect(el.textContent).toBe('Desconectado');
    expect(el.className.includes('home-connection--disconnected')).toBe(true);
    expect(el.className.includes('home-connection')).toBe(true);
  });

  it('renders Desconectado for an empty array', () => {
    const el = renderConnectionStatus([]);

    expect(el.textContent).toBe('Desconectado');
    expect(el.className.includes('home-connection--disconnected')).toBe(true);
    expect(el.className.includes('home-connection')).toBe(true);
  });

  it('renders Desconocido for null without throwing', () => {
    expect(() => renderConnectionStatus(null)).not.toThrow();

    const el = renderConnectionStatus(null);
    expect(el.textContent).toBe('Desconocido');
    expect(el.className.includes('home-connection--unknown')).toBe(true);
    expect(el.className.includes('home-connection')).toBe(true);
    expect(el.id).toBe('home-connection');
    expect(el.getAttribute('role')).toBe('status');
  });
});

describe('renderHero (SPEC 0018, CA3)', () => {
  it('builds the hero widget with title "Seat Ibiza 6F" and a Plataforma chip "MQB A0"', () => {
    const hero = renderHero(VEHICLE_INFO);

    expect(hero).toBeInstanceOf(HTMLElement);
    expect(hero.id).toBe('hero-widget');
    expect(hero.classList.contains('hero-widget')).toBe(true);
    expect(hero.textContent).toContain('Seat Ibiza 6F');
    expect(hero.textContent).toContain('MQB A0');
  });

  it('shows VIN and Matrícula as "—" (no real data in the domain yet)', () => {
    const hero = renderHero(VEHICLE_INFO);
    const text = hero.textContent || '';
    // Both meta chips render the em-dash placeholder (RF/CA3, reconciliación).
    expect((text.match(/—/g) || []).length).toBeGreaterThanOrEqual(2);
  });

  it('includes #hero-badge defaulting to the disconnected state', () => {
    const hero = renderHero(VEHICLE_INFO);
    const badge = hero.querySelector('#hero-badge');
    expect(badge).not.toBeNull();
    expect((badge as HTMLElement).dataset.state).toBe('disconnected');
    expect(badge?.querySelector('.hero-badge-label')?.textContent).toBe('Sin enlace');
  });

  it('first child is the .hero-silhouette wireframe <img> (SPEC 0023, CA2)', () => {
    const hero = renderHero(VEHICLE_INFO);
    const silhouette = hero.firstElementChild as HTMLImageElement;

    expect(silhouette).not.toBeNull();
    expect(silhouette.tagName).toBe('IMG');
    expect(silhouette.classList.contains('hero-silhouette')).toBe(true);
    expect(silhouette.getAttribute('src')).toBe('/img/vehicles/seat-ibiza-6f-wireframe.png');
    expect(silhouette.getAttribute('alt')).toBe('');
    expect(silhouette.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('HEALTH_CARDS (SPEC 0018, RF4)', () => {
  it('defines exactly the battery and coolant cards', () => {
    expect(HEALTH_CARDS).toEqual([
      { id: 'battery', label: 'Voltaje de batería' },
      { id: 'coolant', label: 'Temperatura del refrigerante' },
    ]);
  });
});

describe('renderHealthCard (SPEC 0018, CA4)', () => {
  it('defaults to "nodata": "Sin datos" label, "—" value, 0% bar, no invented numbers', () => {
    const card = renderHealthCard(HEALTH_CARDS[0]);

    expect(card).toBeInstanceOf(HTMLElement);
    expect(card.classList.contains('health-card')).toBe(true);
    expect(card.getAttribute('data-health')).toBe('battery');
    expect(card.getAttribute('data-status')).toBe('nodata');

    const statusEl = card.querySelector('.health-status');
    expect(statusEl?.textContent).toBe('Sin datos');
    expect(statusEl?.className.includes('ok')).toBe(false);
    expect(statusEl?.className.includes('warn')).toBe(false);
    expect(statusEl?.className.includes('danger')).toBe(false);

    expect(card.textContent).not.toMatch(/\d/);

    const bar = card.querySelector('.health-bar span') as HTMLElement | null;
    expect(bar).not.toBeNull();
    expect(bar?.style.width).toBe('0%');
  });

  it('carries the card label text', () => {
    const card = renderHealthCard(HEALTH_CARDS[1]);
    expect(card.textContent).toContain('Temperatura del refrigerante');
  });

  it('never throws for an unknown/absent def', () => {
    expect(() => renderHealthCard({ id: 'x', label: 'X' })).not.toThrow();
  });
});

describe('renderHealthCards (SPEC 0018, RF4)', () => {
  it('renders a .health-cards container with the 2 fixed cards, both nodata', () => {
    const container = renderHealthCards();

    expect(container.classList.contains('health-cards')).toBe(true);
    const cards = container.querySelectorAll('.health-card');
    expect(cards.length).toBe(2);
    expect(Array.from(cards).map((c) => c.getAttribute('data-health'))).toEqual(['battery', 'coolant']);
    expect(Array.from(cards).every((c) => c.getAttribute('data-status') === 'nodata')).toBe(true);
  });
});

describe('connectButtonLabel (SPEC 0018, §3.2)', () => {
  it('returns "Dispositivo conectado" when at least one device is connected', () => {
    expect(connectButtonLabel([dev({ status: 'connected' })])).toBe('Dispositivo conectado');
  });

  it('returns "Reconectar dispositivo" when no device is connected', () => {
    expect(connectButtonLabel([dev({ status: 'disconnected' })])).toBe('Reconectar dispositivo');
  });

  it('returns "Reconectar dispositivo" for null/empty without throwing', () => {
    expect(() => connectButtonLabel(null)).not.toThrow();
    expect(connectButtonLabel(null)).toBe('Reconectar dispositivo');
    expect(connectButtonLabel([])).toBe('Reconectar dispositivo');
  });
});

describe('renderQuickActions (SPEC 0018, CA5)', () => {
  it('renders a <section class="actions"> with an .actions-inner and 3 buttons', () => {
    const section = renderQuickActions(null);

    expect(section.classList.contains('actions')).toBe(true);
    expect(section.querySelector('.actions-inner')).not.toBeNull();
    expect(section.querySelector('#btn-connect')).not.toBeNull();
    expect(section.querySelector('#btn-pair')).not.toBeNull();
    expect(section.querySelector('#btn-clear-dtc')).not.toBeNull();
  });

  it('btn-connect label follows connectButtonLabel(devices)', () => {
    const disconnected = renderQuickActions([dev({ status: 'disconnected' })]);
    expect(disconnected.querySelector('#btn-connect .action-label b')?.textContent).toBe(
      'Reconectar dispositivo',
    );

    const connected = renderQuickActions([dev({ status: 'connected' })]);
    expect(connected.querySelector('#btn-connect .action-label b')?.textContent).toBe(
      'Dispositivo conectado',
    );
  });

  it('btn-clear-dtc is disabled with the exact explanatory title (CA5)', () => {
    const section = renderQuickActions(null);
    const btn = section.querySelector('#btn-clear-dtc') as HTMLButtonElement | null;

    expect(btn).not.toBeNull();
    expect(btn?.disabled).toBe(true);
    expect(btn?.getAttribute('title')).toBe(
      'Requiere lectura/borrado de DTC (Modo 03/04 UDS), no implementado todavía',
    );
  });

  it('never throws for null devices', () => {
    expect(() => renderQuickActions(null)).not.toThrow();
  });
});

describe('pickActiveDeviceId (SPEC 0018, CA6)', () => {
  it('prefers the favorite device', () => {
    const devices = [
      dev({ id: 'a', status: 'connected', isFavorite: false }),
      dev({ id: 'b', status: 'disconnected', isFavorite: true }),
      dev({ id: 'c', status: 'disconnected', isFavorite: false }),
    ];
    expect(pickActiveDeviceId(devices)).toBe('b');
  });

  it('falls back to the connected device when there is no favorite', () => {
    const devices = [
      dev({ id: 'a', status: 'disconnected', isFavorite: false }),
      dev({ id: 'b', status: 'connected', isFavorite: false }),
    ];
    expect(pickActiveDeviceId(devices)).toBe('b');
  });

  it('falls back to the first device when there is no favorite nor connected', () => {
    const devices = [
      dev({ id: 'a', status: 'disconnected', isFavorite: false }),
      dev({ id: 'b', status: 'disconnected', isFavorite: false }),
    ];
    expect(pickActiveDeviceId(devices)).toBe('a');
  });

  it('returns null for null/empty devices, never throws', () => {
    expect(() => pickActiveDeviceId(null)).not.toThrow();
    expect(pickActiveDeviceId(null)).toBeNull();
    expect(pickActiveDeviceId([])).toBeNull();
  });
});

describe('connectActiveDevice (SPEC 0018, CA6)', () => {
  it('invokes apiModule.connectDeviceTransport with the active device id', async () => {
    const connectDeviceTransport = jest.fn().mockResolvedValue(dev({ id: 'b', status: 'connected' }));
    const apiModule = { connectDeviceTransport };
    const devices = [
      dev({ id: 'a', status: 'disconnected', isFavorite: false }),
      dev({ id: 'b', status: 'disconnected', isFavorite: true }),
    ];

    await connectActiveDevice(apiModule, devices);

    expect(connectDeviceTransport).toHaveBeenCalledTimes(1);
    expect(connectDeviceTransport).toHaveBeenCalledWith('b');
  });

  it('does NOT invoke connectDeviceTransport when there is no active device', async () => {
    const connectDeviceTransport = jest.fn();
    const apiModule = { connectDeviceTransport };

    const result = await connectActiveDevice(apiModule, null);

    expect(connectDeviceTransport).not.toHaveBeenCalled();
    expect(result).toBeNull();
  });

  it('does NOT invoke connectDeviceTransport for an empty device list', async () => {
    const connectDeviceTransport = jest.fn();
    const apiModule = { connectDeviceTransport };

    const result = await connectActiveDevice(apiModule, []);

    expect(connectDeviceTransport).not.toHaveBeenCalled();
    expect(result).toBeNull();
  });
});

describe('renderAlertsPanel (SPEC 0018, RF7)', () => {
  it('renders the permanent empty state with the exact copy and zero rows', () => {
    const panel = renderAlertsPanel();

    expect(panel.classList.contains('panel')).toBe(true);
    expect(panel.classList.contains('panel-alerts')).toBe(true);
    expect(panel.textContent).toContain('Alertas recientes del motor');

    const empty = panel.querySelector('.alert-empty');
    expect(empty).not.toBeNull();
    expect(empty?.textContent).toBe('Sin códigos activos. Todo en rango.');

    expect(panel.querySelectorAll('.alert-list li').length).toBe(0);
  });

  it('shows an alert count of "0"', () => {
    const panel = renderAlertsPanel();
    const count = panel.querySelector('.alert-count');
    expect(count?.textContent).toBe('0');
  });

  it('never throws when called with no arguments', () => {
    expect(() => renderAlertsPanel()).not.toThrow();
  });
});
