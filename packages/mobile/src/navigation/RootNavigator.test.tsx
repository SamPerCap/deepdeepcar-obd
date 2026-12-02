/**
 * SPEC 0027 (contract §5, §6.5) — RootNavigator header theming (CA5, RF5).
 * React Navigation's native header chrome isn't reachable via testID/render
 * assertions, so per the contract this is verified at the module level: mock
 * `@react-navigation/native-stack`'s `createNativeStackNavigator` to capture
 * the exact props passed to `Navigator` (screenOptions) and to each `Screen`
 * (per-screen options), then assert on those captured props directly.
 *
 * `Screen` mocks return null (screens are never actually rendered), so the
 * real screen components are only imported at module load time, not mounted
 * — no need to mock Home/Dashboard/Devices/Diagnostic/TelemetryAdvanced
 * individually for this to be safe.
 */
import React from 'react';
import { render, fireEvent, screen } from '@testing-library/react-native';
import { colors, fonts } from '@/theme/tokens';

let navProps: { screenOptions?: Record<string, unknown> } = {};
const screens: Record<string, { options?: Record<string, unknown> }> = {};

jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: () => ({
    Navigator: (props: { screenOptions?: Record<string, unknown>; children?: React.ReactNode }) => {
      navProps = props;
      return <>{props.children}</>;
    },
    Screen: (props: { name: string; options?: Record<string, unknown> }) => {
      screens[props.name] = props;
      return null;
    }
  })
}));

import { RootNavigator, withTabBar } from './RootNavigator';

describe('RootNavigator (SPEC 0027 — Revlink theming, CA5)', () => {
  it('themes the native header at the Stack.Navigator level (colors.surface / colors.fg / fonts.mono)', () => {
    render(<RootNavigator />);

    const screenOptions = navProps.screenOptions as {
      headerStyle: { backgroundColor: string };
      headerTintColor: string;
      headerTitleStyle: { fontFamily: string };
    };

    expect(screenOptions.headerStyle.backgroundColor).toBe(colors.surface);
    expect(screenOptions.headerTintColor).toBe(colors.fg);
    expect(screenOptions.headerTitleStyle.fontFamily).toBe(fonts.mono);
  });

  it('Home keeps its header hidden (own AppHeader, unaffected by the themed native header)', () => {
    render(<RootNavigator />);

    expect(screens.Home.options?.headerShown).toBe(false);
  });
});

describe('RootNavigator (paso 2 — cinco pestañas)', () => {
  it('registra las cinco pestañas con su título y sin flecha de volver', () => {
    render(<RootNavigator />);
    expect(screens.TelemetryAdvanced.options?.title).toBe('En vivo');
    expect(screens.Health.options?.title).toBe('Diagnóstico');
    expect(screens.History.options?.title).toBe('Historial');
    expect(screens.Settings.options?.title).toBe('Ajustes');
    for (const tab of ['TelemetryAdvanced', 'Health', 'History', 'Settings']) {
      expect(screens[tab].options?.headerBackVisible).toBe(false);
    }
  });

  it('conserva las rutas de detalle de los enlaces internos', () => {
    render(<RootNavigator />);
    for (const name of ['Dashboard', 'Devices', 'Diagnostic', 'Logs']) expect(screens[name]).toBeDefined();
  });
});

describe('withTabBar', () => {
  it('pinta la barra; entre pestañas reemplaza y a Inicio vuelve sin remontarla', () => {
    const navigation = { popToTop: jest.fn(), navigate: jest.fn(), replace: jest.fn() };
    const Tab = withTabBar('Health', () => null) as unknown as React.ComponentType<Record<string, unknown>>;
    render(<Tab navigation={navigation} route={{ name: 'Health', key: 'h' }} />);
    expect(screen.getByTestId('main-nav-Health').props.accessibilityState.selected).toBe(true);
    fireEvent.press(screen.getByTestId('main-nav-History'));
    expect(navigation.replace).toHaveBeenCalledWith('History');
    fireEvent.press(screen.getByTestId('main-nav-Home'));
    expect(navigation.popToTop).toHaveBeenCalledTimes(1);
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('desde Inicio apila la pestaña encima', () => {
    const navigation = { popToTop: jest.fn(), navigate: jest.fn(), replace: jest.fn() };
    const Tab = withTabBar('Home', () => null) as unknown as React.ComponentType<Record<string, unknown>>;
    render(<Tab navigation={navigation} route={{ name: 'Home', key: 'k' }} />);
    fireEvent.press(screen.getByTestId('main-nav-Settings'));
    expect(navigation.navigate).toHaveBeenCalledWith('Settings');
  });
});
