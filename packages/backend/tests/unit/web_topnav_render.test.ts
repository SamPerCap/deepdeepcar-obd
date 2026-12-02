import {
  CONN_PILL_LABELS,
  HERO_BADGE_LABELS,
  connPillStateFromStatus,
  applyConnPillState,
  applyHeroBadge,
  syncConnUi,
} from '../../public/js/views/topnav.js';

/**
 * Builds a detached #connection-status element carrying the given status
 * class, mirroring what app.js:refreshHealth() writes in production.
 */
const statusEl = (state: 'connected' | 'disconnected' | null): HTMLElement | null => {
  if (state === null) return null;
  const el = document.createElement('div');
  el.id = 'connection-status';
  el.className = `status status--${state}`;
  return el;
};

/** Builds a detached #conn-pill with the exact topnav.js markup shape. */
const buildPill = (): HTMLElement => {
  const pill = document.createElement('button');
  pill.id = 'conn-pill';
  pill.className = 'conn-pill';
  pill.dataset.state = 'disconnected';
  const icon = document.createElement('span');
  icon.className = 'conn-icon';
  const dot = document.createElement('span');
  dot.className = 'conn-dot';
  const label = document.createElement('span');
  label.className = 'conn-label';
  label.textContent = 'Sin enlace';
  pill.append(icon, dot, label);
  return pill;
};

/** Builds a detached #hero-badge with the exact home.js markup shape. */
const buildHeroBadge = (): HTMLElement => {
  const badge = document.createElement('div');
  badge.id = 'hero-badge';
  badge.dataset.state = 'disconnected';
  const pulse = document.createElement('span');
  pulse.className = 'pulse-dot';
  const label = document.createElement('span');
  label.className = 'hero-badge-label';
  label.textContent = 'Sin enlace';
  badge.append(pulse, label);
  return badge;
};

describe('CONN_PILL_LABELS / HERO_BADGE_LABELS (SPEC 0018, §3.1)', () => {
  it('exposes the exact 3-state labels for the pill', () => {
    expect(CONN_PILL_LABELS).toEqual({
      connected: 'Conectado · OBD-II',
      connecting: 'Sincronizando…',
      disconnected: 'Sin enlace',
    });
  });

  it('exposes the exact 3-state labels for the hero badge', () => {
    expect(HERO_BADGE_LABELS).toEqual({
      connected: 'Enlace activo',
      connecting: 'Sincronizando…',
      disconnected: 'Sin enlace',
    });
  });
});

describe('connPillStateFromStatus (SPEC 0018, §4)', () => {
  it('returns "connected" when #connection-status carries status--connected', () => {
    expect(connPillStateFromStatus(statusEl('connected'))).toBe('connected');
  });

  it('returns "disconnected" when #connection-status carries status--disconnected', () => {
    expect(connPillStateFromStatus(statusEl('disconnected'))).toBe('disconnected');
  });

  it('returns "disconnected" for any other/absent class (no status--connected)', () => {
    const el = document.createElement('div');
    el.className = 'status';
    expect(connPillStateFromStatus(el)).toBe('disconnected');
  });

  it('never throws for null and defaults to "disconnected"', () => {
    expect(() => connPillStateFromStatus(null)).not.toThrow();
    expect(connPillStateFromStatus(null)).toBe('disconnected');
  });
});

describe('applyConnPillState (SPEC 0018, §3.1 / riesgo 7)', () => {
  it('sets data-state and the .conn-label textContent for each state', () => {
    for (const state of ['connected', 'connecting', 'disconnected'] as const) {
      const pill = buildPill();
      applyConnPillState(pill, state);
      expect(pill.dataset.state).toBe(state);
      expect(pill.querySelector('.conn-label')?.textContent).toBe(CONN_PILL_LABELS[state]);
    }
  });

  it('writes into the .conn-label child without destroying sibling .conn-dot/.conn-icon', () => {
    const pill = buildPill();
    applyConnPillState(pill, 'connected');
    expect(pill.querySelector('.conn-dot')).not.toBeNull();
    expect(pill.querySelector('.conn-icon')).not.toBeNull();
    expect(pill.children.length).toBe(3);
  });

  it('never throws for a null pill or a pill missing .conn-label', () => {
    expect(() => applyConnPillState(null, 'connected')).not.toThrow();
    expect(() => applyConnPillState(document.createElement('button'), 'connected')).not.toThrow();
  });
});

describe('applyHeroBadge (SPEC 0018, §3.1 / riesgo 7)', () => {
  it('sets data-state and the .hero-badge-label textContent for each state', () => {
    for (const state of ['connected', 'connecting', 'disconnected'] as const) {
      const badge = buildHeroBadge();
      applyHeroBadge(badge, state);
      expect(badge.dataset.state).toBe(state);
      expect(badge.querySelector('.hero-badge-label')?.textContent).toBe(HERO_BADGE_LABELS[state]);
    }
  });

  it('writes into the .hero-badge-label child without destroying the sibling .pulse-dot', () => {
    const badge = buildHeroBadge();
    applyHeroBadge(badge, 'connecting');
    expect(badge.querySelector('.pulse-dot')).not.toBeNull();
    expect(badge.children.length).toBe(2);
  });

  it('never throws for a null badge or a badge missing .hero-badge-label', () => {
    expect(() => applyHeroBadge(null, 'connected')).not.toThrow();
    expect(() => applyHeroBadge(document.createElement('div'), 'connected')).not.toThrow();
  });
});

describe('syncConnUi (SPEC 0018, CA2)', () => {
  const buildRoot = (): { root: HTMLElement; pill: HTMLElement; badge: HTMLElement } => {
    const root = document.createElement('div');
    const pill = buildPill();
    const badge = buildHeroBadge();
    root.append(pill, badge);
    return { root, pill, badge };
  };

  it('drives #conn-pill and #hero-badge to "connected" when #connection-status is status--connected', () => {
    const { root, pill, badge } = buildRoot();
    syncConnUi(statusEl('connected'), root);

    expect(pill.dataset.state).toBe('connected');
    expect(pill.querySelector('.conn-label')?.textContent).toBe(CONN_PILL_LABELS.connected);
    expect(badge.dataset.state).toBe('connected');
    expect(badge.querySelector('.hero-badge-label')?.textContent).toBe(HERO_BADGE_LABELS.connected);
  });

  it('drives #conn-pill and #hero-badge to "disconnected" when #connection-status is status--disconnected', () => {
    const { root, pill, badge } = buildRoot();
    // Start from a "connected" pill/badge to prove the change actually flips.
    applyConnPillState(pill, 'connected');
    applyHeroBadge(badge, 'connected');

    syncConnUi(statusEl('disconnected'), root);

    expect(pill.dataset.state).toBe('disconnected');
    expect(pill.querySelector('.conn-label')?.textContent).toBe(CONN_PILL_LABELS.disconnected);
    expect(badge.dataset.state).toBe('disconnected');
    expect(badge.querySelector('.hero-badge-label')?.textContent).toBe(HERO_BADGE_LABELS.disconnected);
  });

  it('defaults to document when root is omitted and does not throw without a matching pill/badge', () => {
    expect(() => syncConnUi(statusEl('connected'))).not.toThrow();
  });

  it('never throws when statusEl or root is null, or when #conn-pill/#hero-badge are absent', () => {
    const empty = document.createElement('div');
    expect(() => syncConnUi(null, empty)).not.toThrow();
    expect(() => syncConnUi(statusEl('connected'), empty)).not.toThrow();
    expect(() => syncConnUi(null, null as unknown as HTMLElement)).not.toThrow();
  });
});
