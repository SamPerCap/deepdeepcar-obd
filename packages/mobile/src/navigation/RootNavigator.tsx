/**
 * Root stack (SPEC 0008, D1) with four tabs (SPEC 0072): Inicio (Home), Coche (Health),
 * Datos (Explorer: Sensores / En vivo / Historial segments) and Ajustes (Settings).
 * The tabs are root screens of the same stack with `MainNavBar` below:
 * route names are kept, so `navigate('Health')`, `navigate('Dashboard', { ref })`
 * and other internal links keep working. Dashboard, Devices, Logs and Diagnostic are details
 * stacked on top, with native header and «back».
 */
import React from 'react';
import { View, StyleSheet } from 'react-native';
import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack';
import { HomeScreen } from '@/screens/HomeScreen';
import { DashboardScreen } from '@/screens/DashboardScreen';
import { DevicesScreen } from '@/screens/DevicesScreen';
import { DiagnosticProbeScreen } from '@/screens/DiagnosticProbeScreen';
import { SettingsScreen } from '@/screens/SettingsScreen';
import { LogsScreen } from '@/screens/LogsScreen';
import { HealthScreen } from '@/screens/HealthScreen';
import { UnitDetailScreen } from '@/screens/UnitDetailScreen';
import { ecuName } from '@/core/constants/ecu_names';
import { HistoryDetailScreen } from '@/screens/HistoryDetailScreen';
import { DataScreen } from '@/screens/DataScreen';
import { MainNavBar, mainNavItem, switchTab, type MainNavTarget } from '@/components/MainNavBar';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { SweepSummaryLine } from '@/components/SweepSummaryLine';
import { EngineCodesScreen } from '@/screens/EngineCodesScreen';
import { TripCompareScreen } from '@/screens/TripCompareScreen';
import type { RootStackParamList } from '@/navigation/types';
import { getDisplayMeta } from '@/lib/sensor_display_catalog';
import { colors, fonts } from '@/theme/tokens';

const Stack = createNativeStackNavigator<RootStackParamList>();

type TabProps<K extends MainNavTarget> = NativeStackScreenProps<RootStackParamList, K>;

/** Wraps a root screen with the tab bar (`switchTab`: Inicio always at the bottom). */
export function withTabBar<K extends MainNavTarget>(
  tab: K,
  Screen: React.ComponentType<TabProps<K>>
): React.ComponentType<TabProps<K>> {
  const item = mainNavItem(tab);
  function TabScreen(props: TabProps<K>): React.JSX.Element {
    return (
      <View style={styles.tab}>
        {/* UI step 7: large title with icon on each tab; Inicio draws it with brand and status (AppHeader). */}
        {tab === 'Home' ? null : <ScreenHeader testID={`tab-header-${tab}`} title={item.label} icon={item.iconActive} />}
        {/* SPEC 0077: background sweep progress (0071) on every tab; opens Coche → Centralitas «Avanzado». */}
        <SweepSummaryLine onPress={() => props.navigation.navigate('Health', { segment: 'units', advanced: true })} />
        <View style={styles.tab}>
          <Screen {...props} />
        </View>
        <MainNavBar current={tab} onNavigate={(target) => switchTab(props.navigation, tab, target)} />
      </View>
    );
  }
  TabScreen.displayName = `Tab(${tab})`;
  return TabScreen;
}

const HomeTab = withTabBar('Home', HomeScreen);
const CarTab = withTabBar('Health', HealthScreen);
const DataTab = withTabBar('Explorer', DataScreen);
const SettingsTab = withTabBar('Settings', SettingsScreen);

/**
 * Tabs show no back arrow: the system «back» returns to Inicio. UI step 7: no
 * native header (replaced by `ScreenHeader`, larger and with an icon); `title` is kept.
 */
const TAB_OPTIONS = { headerShown: false, headerBackVisible: false, animation: 'none' } as const;

/** The app's root navigator: a native stack starting on Home. */
export function RootNavigator(): React.JSX.Element {
  return (
    <Stack.Navigator
      initialRouteName="Home"
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.fg,
        headerTitleStyle: { fontFamily: fonts.mono }
      }}
    >
      <Stack.Screen name="Home" component={HomeTab} options={{ headerShown: false, animation: 'none' }} />
      <Stack.Screen name="Health" component={CarTab} options={{ ...TAB_OPTIONS, title: 'Coche' }} />
      <Stack.Screen name="Explorer" component={DataTab} options={{ ...TAB_OPTIONS, title: 'Datos' }} />
      <Stack.Screen name="Settings" component={SettingsTab} options={{ ...TAB_OPTIONS, title: 'Ajustes' }} />
      <Stack.Screen
        name="Dashboard"
        component={DashboardScreen}
        options={({ route }) => ({ title: getDisplayMeta(route.params?.ref ?? '')?.name ?? 'Detalle' })}
      />
      <Stack.Screen name="Devices" component={DevicesScreen} options={{ title: 'Dispositivos' }} />
      <Stack.Screen
        name="Diagnostic"
        component={DiagnosticProbeScreen}
        options={{ title: 'Diagnóstico BLE' }}
      />
      <Stack.Screen name="Logs" component={LogsScreen} options={{ title: 'Registros' }} />
      <Stack.Screen name="HistoryDetail" component={HistoryDetailScreen} options={{ title: 'Detalle' }} />
      <Stack.Screen name="EngineCodes" component={EngineCodesScreen} options={{ title: 'Códigos del motor' }} />
      <Stack.Screen name="TripCompare" component={TripCompareScreen} options={{ title: 'Comparar viajes' }} />
      <Stack.Screen name="UnitDetail" component={UnitDetailScreen} options={({ route }) => ({ title: ecuName(route.params?.address ?? '') })} />
    </Stack.Navigator>
  );
}

const styles = StyleSheet.create({
  tab: { flex: 1, backgroundColor: colors.bg }
});
