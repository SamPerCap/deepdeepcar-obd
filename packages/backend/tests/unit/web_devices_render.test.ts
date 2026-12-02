import { renderDeviceRow, renderDeviceList, renderMessage } from '../../public/js/views/devices.js';

const dev = (over: Record<string, unknown> = {}): any => ({
  id: 'd1',
  address: 'AA:BB',
  name: 'Vgate',
  status: 'connected',
  lastConnected: '2026-07-07T10:00:00.000Z',
  isFavorite: false,
  ...over,
});

describe('views/devices.js render functions (SPEC 0013, CA2)', () => {
  it('renderDeviceRow builds the row with name/address/status/lastConnected', () => {
    const row = renderDeviceRow(dev());

    expect(row).toBeInstanceOf(HTMLLIElement);
    expect(row.className).toBe('device-row');
    expect(row.getAttribute('data-id')).toBe('d1');
    expect(row.querySelector('.device-name')?.textContent).toBe('Vgate');
    expect(row.querySelector('.device-address')?.textContent).toBe('AA:BB');

    const statusEl = row.querySelector('.device-status');
    expect(statusEl?.textContent).toBe('connected');
    expect(statusEl?.classList.contains('device-status--connected')).toBe(true);

    expect(row.querySelector('.device-last-connected')?.textContent).toBe('2026-07-07T10:00:00.000Z');
  });

  it('renderDeviceRow shows em-dash for null lastConnected', () => {
    const row = renderDeviceRow(dev({ lastConnected: null }));
    expect(row.querySelector('.device-last-connected')?.textContent).toBe('—');
  });

  it('renderDeviceRow applies the disconnected modifier class', () => {
    const row = renderDeviceRow(dev({ status: 'disconnected' }));
    const statusEl = row.querySelector('.device-status');
    expect(statusEl?.classList.contains('device-status--disconnected')).toBe(true);
  });

  it('renderDeviceRow renders the favorite toggle button with correct state', () => {
    const favRow = renderDeviceRow(dev({ isFavorite: true }));
    const favBtn = favRow.querySelector('.device-favorite');
    expect(favBtn?.getAttribute('aria-pressed')).toBe('true');
    expect(favBtn?.textContent).toBe('★');

    const unfavRow = renderDeviceRow(dev({ isFavorite: false }));
    const unfavBtn = unfavRow.querySelector('.device-favorite');
    expect(unfavBtn?.getAttribute('aria-pressed')).toBe('false');
    expect(unfavBtn?.textContent).toBe('☆');
  });

  it('renderDeviceRow renders reconnect, connect-transport and delete action buttons', () => {
    const row = renderDeviceRow(dev());

    const reconnectBtn = row.querySelector('.device-reconnect');
    expect(reconnectBtn?.getAttribute('data-action')).toBe('reconnect');
    expect(reconnectBtn?.getAttribute('data-id')).toBe('d1');

    const connectTransportBtn = row.querySelector('.device-connect-transport');
    expect(connectTransportBtn?.getAttribute('data-action')).toBe('connect-transport');
    expect(connectTransportBtn?.getAttribute('data-id')).toBe('d1');

    const deleteBtn = row.querySelector('.device-delete');
    expect(deleteBtn?.getAttribute('data-action')).toBe('delete');
    expect(deleteBtn?.getAttribute('data-id')).toBe('d1');
  });

  it('renderDeviceList renders one row per device in order', () => {
    const ul = document.createElement('ul');
    const result = renderDeviceList([dev({ id: 'a', name: 'A' }), dev({ id: 'b', name: 'B' })], ul);

    const rows = ul.querySelectorAll('.device-row');
    expect(rows.length).toBe(2);
    expect(rows[0].querySelector('.device-name')?.textContent).toBe('A');
    expect(rows[1].querySelector('.device-name')?.textContent).toBe('B');
    expect(result).toBe(ul);
  });

  it('renderDeviceList renders the empty state with no rows', () => {
    const ul = document.createElement('ul');
    renderDeviceList([], ul);

    expect(ul.querySelectorAll('.device-row').length).toBe(0);
    const emptyEls = ul.querySelectorAll('.device-empty');
    expect(emptyEls.length).toBe(1);
    expect(emptyEls[0].textContent).toBe('No hay dispositivos.');
  });

  it('renderDeviceList clears prior content before rendering', () => {
    const ul = document.createElement('ul');
    ul.innerHTML = '<li class="stale"></li>';

    renderDeviceList([dev()], ul);

    expect(ul.querySelector('.stale')).toBeNull();
    expect(ul.querySelectorAll('.device-row').length).toBe(1);
  });

  it('renderMessage builds an error banner by default and an info banner when requested', () => {
    const errorEl = renderMessage('boom');
    expect(errorEl.className).toBe('device-message device-message--error');
    expect(errorEl.textContent).toBe('boom');
    expect(errorEl.getAttribute('role')).toBe('status');

    const infoEl = renderMessage('hi', 'info');
    expect(infoEl.className).toBe('device-message device-message--info');
  });
});
