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

// SPEC 0077: the global sweep strip is a stub here (its own rules are tested with SweepSummaryLine).
jest.mock('@/components/SweepSummaryLine', () => {
  const { Text } = jest.requireActual('react-native');
  return { SweepSummaryLine: ({ onPress }: { onPress?: () => void }) => <Text testID="sweep-strip-stub" onPress={onPress}>strip</Text> };
});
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

describe('RootNavigator (SPEC 0072 — four tabs)', () => {
  it('registers the four tabs with their title and no back arrow', () => {
    render(<RootNavigator />);
    expect(screens.Health.options?.title).toBe('Coche');
    expect(screens.Explorer.options?.title).toBe('Datos');
    expect(screens.Settings.options?.title).toBe('Ajustes');
    for (const tab of ['Health', 'Explorer', 'Settings']) {
      expect(screens[tab].options?.headerBackVisible).toBe(false);
      expect(screens[tab].options?.headerShown).toBe(false);
    }
  });

  it('the En vivo list and History are no longer routes of their own (they are Datos segments)', () => {
    render(<RootNavigator />);
    expect(screens.TelemetryAdvanced).toBeUndefined();
    expect(screens.History).toBeUndefined();
    expect(screens.HistoryDetail).toBeDefined();
  });

  it('keeps the detail routes of the internal links', () => {
    render(<RootNavigator />);
    for (const name of ['Dashboard', 'Devices', 'Diagnostic', 'Logs']) expect(screens[name]).toBeDefined();
  });
});

describe('withTabBar', () => {
  it('renders the bar; between tabs it replaces and returning to Inicio does not remount it', () => {
    const navigation = { popToTop: jest.fn(), navigate: jest.fn(), replace: jest.fn() };
    const Tab = withTabBar('Health', () => null) as unknown as React.ComponentType<Record<string, unknown>>;
    render(<Tab navigation={navigation} route={{ name: 'Health', key: 'h' }} />);
    expect(screen.getByTestId('main-nav-Health').props.accessibilityState.selected).toBe(true);
    fireEvent.press(screen.getByTestId('main-nav-Explorer'));
    expect(navigation.replace).toHaveBeenCalledWith('Explorer');
    fireEvent.press(screen.getByTestId('main-nav-Settings'));
    expect(navigation.replace).toHaveBeenCalledWith('Settings');
    fireEvent.press(screen.getByTestId('main-nav-Home'));
    expect(navigation.popToTop).toHaveBeenCalledTimes(1);
    expect(navigation.navigate).not.toHaveBeenCalled();
  });

  it('SPEC 0077: the sweep strip sits on every tab and opens Coche → Centralitas «Avanzado»', () => {
    for (const tab of ['Home', 'Health', 'Explorer', 'Settings'] as const) {
      const navigation = { popToTop: jest.fn(), navigate: jest.fn(), replace: jest.fn() };
      const Tab = withTabBar(tab, () => null) as unknown as React.ComponentType<Record<string, unknown>>;
      const r = render(<Tab navigation={navigation} route={{ name: tab, key: tab }} />);
      fireEvent.press(screen.getByTestId('sweep-strip-stub'));
      expect(navigation.navigate).toHaveBeenCalledWith('Health', { segment: 'units', advanced: true });
      r.unmount();
    }
  });

  it('from Inicio it stacks the tab on top', () => {
    const navigation = { popToTop: jest.fn(), navigate: jest.fn(), replace: jest.fn() };
    const Tab = withTabBar('Home', () => null) as unknown as React.ComponentType<Record<string, unknown>>;
    render(<Tab navigation={navigation} route={{ name: 'Home', key: 'k' }} />);
    fireEvent.press(screen.getByTestId('main-nav-Settings'));
    expect(navigation.navigate).toHaveBeenCalledWith('Settings');
  });
});
