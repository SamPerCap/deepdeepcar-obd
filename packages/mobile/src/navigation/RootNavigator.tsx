/**
 * Root stack (SPEC 0008, D1) con cinco pestañas por intención (evolución de UI, paso 2):
 * Inicio (Home), En vivo (TelemetryAdvanced), Diagnóstico (Health), Historial (History) y
 * Ajustes (Settings). Las pestañas son pantallas raíz del mismo stack con `MainNavBar` debajo:
 * se conservan los nombres de ruta, así los `navigate('Health')`, `navigate('Dashboard', { ref })`
 * y demás enlaces internos siguen funcionando. Dashboard, Devices, Logs y Diagnostic son detalles
 * apilados encima, con cabecera nativa y «atrás».
 */
import React from 'react';
import { View, StyleSheet } from 'react-native';
import { createNativeStackNavigator, type NativeStackScreenProps } from '@react-navigation/native-stack';
import { HomeScreen } from '@/screens/HomeScreen';
import { DashboardScreen } from '@/screens/DashboardScreen';
import { DevicesScreen } from '@/screens/DevicesScreen';
import { DiagnosticProbeScreen } from '@/screens/DiagnosticProbeScreen';
import { TelemetryAdvancedScreen } from '@/screens/TelemetryAdvancedScreen';
import { SettingsScreen } from '@/screens/SettingsScreen';
import { LogsScreen } from '@/screens/LogsScreen';
import { HealthScreen } from '@/screens/HealthScreen';
import { HistoryScreen } from '@/screens/HistoryScreen';
import { HistoryDetailScreen } from '@/screens/HistoryDetailScreen';
import { ExplorerScreen } from '@/screens/ExplorerScreen';
import { MainNavBar, mainNavItem, switchTab, type MainNavTarget } from '@/components/MainNavBar';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import type { RootStackParamList } from '@/navigation/types';
import { getDisplayMeta } from '@/lib/sensor_display_catalog';
import { colors, fonts } from '@/theme/tokens';

const Stack = createNativeStackNavigator<RootStackParamList>();

type TabProps<K extends MainNavTarget> = NativeStackScreenProps<RootStackParamList, K>;

/** Envuelve una pantalla raíz con la barra de pestañas (`switchTab`: Inicio siempre debajo). */
export function withTabBar<K extends MainNavTarget>(
  tab: K,
  Screen: React.ComponentType<TabProps<K>>
): React.ComponentType<TabProps<K>> {
  const item = mainNavItem(tab);
  function TabScreen(props: TabProps<K>): React.JSX.Element {
    return (
      <View style={styles.tab}>
        {/* UI paso 7: título grande con icono en cada pestaña; Inicio lo pinta con marca y estado (AppHeader). */}
        {tab === 'Home' ? null : <ScreenHeader testID={`tab-header-${tab}`} title={item.label} icon={item.iconActive} />}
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
const LiveTab = withTabBar('TelemetryAdvanced', TelemetryAdvancedScreen);
const DiagnosisTab = withTabBar('Health', HealthScreen);
const HistoryTab = withTabBar('History', HistoryScreen);
const SettingsTab = withTabBar('Settings', SettingsScreen);

/**
 * Las pestañas no muestran flecha de volver: «atrás» del sistema regresa a Inicio. UI paso 7: sin
 * cabecera nativa (la sustituye `ScreenHeader`, más grande y con icono); `title` se conserva.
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
      <Stack.Screen name="TelemetryAdvanced" component={LiveTab} options={{ ...TAB_OPTIONS, title: 'En vivo' }} />
      <Stack.Screen name="Health" component={DiagnosisTab} options={{ ...TAB_OPTIONS, title: 'Diagnóstico' }} />
      <Stack.Screen name="History" component={HistoryTab} options={{ ...TAB_OPTIONS, title: 'Historial' }} />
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
      <Stack.Screen name="Explorer" component={ExplorerScreen} options={{ title: 'Explorador de datos' }} />
    </Stack.Navigator>
  );
}

const styles = StyleSheet.create({
  tab: { flex: 1, backgroundColor: colors.bg }
});
