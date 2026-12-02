/**
 * SPEC 0025 — AppHeader (CA2: connection pill states; CA7: menu with 5 links
 * + disabled logout + Devices navigation).
 * SPEC 0026 (§11.3) — RF6 activates the "Telemetría avanzada" link (no longer
 * a placeholder): its "Próximamente" note is gone and pressing it now
 * navigates.
 * SPEC 0028 (contract §10.3/§10.5) — RF3 activates the last remaining
 * placeholder, "Ajustes": `placeholder: false` now, so NO item in
 * HEADER_MENU_ITEMS is a placeholder anymore. Pressing it invokes
 * onNavigate('Settings') and closes the menu (same pattern as the
 * "Telemetría avanzada" case below).
 * SPEC 0029 (contract §7.3/§35) — adds a 5th, non-placeholder link,
 * "Registros" (key 'Logs'), as the last item before logout.
 *
 * No SafeAreaProvider/mock needed: `AppHeader` only wraps itself in
 * `<SafeAreaView edges={['top']}>` (contract §3.3), and that component reads
 * no context (verified in react-native-safe-area-context/src/SafeAreaView.tsx
 * — it forwards `edges` straight to the native host view). React Native's own
 * jest preset already mocks `NativeComponentRegistry`/`requireNativeComponent`
 * globally, so the real (unmocked) SafeAreaView renders fine standalone. The
 * real `<SafeAreaProvider>` was deliberately NOT used here: it renders `null`
 * until a native `onInsetsChange` event arrives (which never fires under
 * jest), so wrapping with it unmocked would blank out the whole tree.
 */
import React from 'react';
import { render, screen } from '@testing-library/react-native';
import '@testing-library/react-native/extend-expect';
import { AppHeader, CONN_PILL_LABELS, CONN_PILL_COLORS } from './AppHeader';
import type { ConnectionStatus } from '@/store/device_store';

function renderHeader(connectionStatus: ConnectionStatus, demo = false) {
  render(<AppHeader connectionStatus={connectionStatus} demo={demo} />);
}

const STATUSES: ConnectionStatus[] = ['connected', 'connecting', 'disconnected'];

describe('AppHeader (SPEC 0025 — CA2, connection pill)', () => {
  it('renders the brand and tagline', () => {
    renderHeader('disconnected');

    expect(screen.getByTestId('app-header-brand').props.children).toBe('DeepDeepCar');
  });

  it.each(STATUSES)('shows the exact label for connectionStatus="%s"', (status) => {
    renderHeader(status);

    expect(screen.getByTestId('conn-pill-label').props.children).toBe(CONN_PILL_LABELS[status]);
  });

  it.each(STATUSES)('shows the exact dot color for connectionStatus="%s"', (status) => {
    renderHeader(status);

    expect(screen.getByTestId('conn-pill-dot')).toHaveStyle({
      backgroundColor: CONN_PILL_COLORS[status]
    });
  });
});

describe('AppHeader (auditoría 2026-11-29, bloque C: P1-11 y U3)', () => {
  it('ya no tiene el menú-avatar «DC»: la navegación vive en MainNavBar y en la cabecera nativa', () => {
    renderHeader('connected');
    expect(screen.queryByTestId('header-menu-trigger')).toBeNull();
  });

  it('muestra el distintivo DEMO solo en sesión de demo/simulador', () => {
    renderHeader('connected', true);
    expect(screen.getByTestId('demo-badge')).toBeTruthy();
  });

  it('sin demo no hay distintivo', () => {
    renderHeader('connected');
    expect(screen.queryByTestId('demo-badge')).toBeNull();
  });
});
