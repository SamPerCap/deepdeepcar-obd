/**
 * Root stack navigation types (SPEC 0008, D1). Kept in a dedicated module so
 * screens can import only the *types* (erased at runtime) without creating an
 * import cycle with RootNavigator, which imports the screen components.
 */
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { HistoryKind } from '@/lib/history_timeline';

/** Route params for the root stack. Home takes none; Dashboard needs the sensor ref. */
export type RootStackParamList = {
  Home: undefined;
  Dashboard: { ref: string };
  Devices: undefined;
  Diagnostic: undefined;
  TelemetryAdvanced: undefined;
  Settings: undefined;
  Logs: undefined;
  Health: undefined;
  History: undefined;
  /** UI paso 3: detalle de una entrada del Historial (grabación, chequeo, averías o informe). */
  HistoryDetail: { kind: HistoryKind; id: number };
  /** UI paso 4: Explorador de PIDs/DIDs (producto; DiagnosticProbe sigue en Desarrollador). */
  Explorer: undefined;
};

/** Typed props for the Home screen (navigation + route). */
export type HomeScreenProps = NativeStackScreenProps<RootStackParamList, 'Home'>;

/** Typed props for the Dashboard screen (navigation + route with sensor param). */
export type DashboardScreenProps = NativeStackScreenProps<RootStackParamList, 'Dashboard'>;

/** Typed props for the Devices screen (navigation + route, no params). */
export type DevicesScreenProps = NativeStackScreenProps<RootStackParamList, 'Devices'>;

/** Typed props for the Diagnostic probe screen (navigation + route, no params). */
export type DiagnosticScreenProps = NativeStackScreenProps<RootStackParamList, 'Diagnostic'>;

/** Typed props for the Telemetry Advanced screen (navigation + route, no params). */
export type TelemetryAdvancedScreenProps = NativeStackScreenProps<RootStackParamList, 'TelemetryAdvanced'>;

/** Typed props for the Settings screen (navigation + route, no params). */
export type SettingsScreenProps = NativeStackScreenProps<RootStackParamList, 'Settings'>;

/** Typed props for the Logs screen (navigation + route, no params). */
export type LogsScreenProps = NativeStackScreenProps<RootStackParamList, 'Logs'>;

/** Typed props for the car health screen (SPEC 0046+: DTC, pre-ITV, segunda mano, chequeo). */
export type HealthScreenProps = NativeStackScreenProps<RootStackParamList, 'Health'>;

/** Typed props for the History tab (evolución de UI, paso 3). */
export type HistoryScreenProps = NativeStackScreenProps<RootStackParamList, 'History'>;

/** Typed props for the History detail screen (UI paso 3). */
export type HistoryDetailScreenProps = NativeStackScreenProps<RootStackParamList, 'HistoryDetail'>;

/** Typed props for the PID/DID explorer (UI paso 4). */
export type ExplorerScreenProps = NativeStackScreenProps<RootStackParamList, 'Explorer'>;
