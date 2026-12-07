/**
 * Root stack navigation types (SPEC 0008, D1). Kept in a dedicated module so
 * screens can import only the *types* (erased at runtime) without creating an
 * import cycle with RootNavigator, which imports the screen components.
 */
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import type { HistoryKind } from '@/lib/history_timeline';
import type { SensorsFilter } from '@/lib/sensors_view';

/** Route params for the root stack. Home takes none; Dashboard needs the sensor ref. */
export type RootStackParamList = {
  Home: undefined;
  Dashboard: { ref: string };
  Devices: undefined;
  Diagnostic: undefined;
  Settings: undefined;
  Logs: undefined;
  /** SPEC 0072: «Coche» tab; `segment` opens a sub-view directly (deep link). */
  Health: { segment?: CarSegment } | undefined;
  /** UI step 3: detail of a History entry (recording, check, faults or report). */
  HistoryDetail: { kind: HistoryKind; id: number };
  /**
   * UI step 4: PID/DID Explorer (product; DiagnosticProbe remains under Developer).
   * SPEC 0058: shown as «Sensores»; Home's counters open it with a filter.
   * SPEC 0072: the «Datos» tab; `segment` picks Sensores / En vivo / Historial.
   */
  Explorer: { filter?: SensorsFilter; segment?: DataSegment } | undefined;
};

/** SPEC 0072: segments of the «Coche» tab (`Health` route). */
export type CarSegment = 'faults' | 'health';

/** SPEC 0072: segments of the «Datos» tab (`Explorer` route). */
export type DataSegment = 'sensors' | 'live' | 'history';

/** Typed props for the Home screen (navigation + route). */
export type HomeScreenProps = NativeStackScreenProps<RootStackParamList, 'Home'>;

/** Typed props for the Dashboard screen (navigation + route with sensor param). */
export type DashboardScreenProps = NativeStackScreenProps<RootStackParamList, 'Dashboard'>;

/** Typed props for the Devices screen (navigation + route, no params). */
export type DevicesScreenProps = NativeStackScreenProps<RootStackParamList, 'Devices'>;

/** Typed props for the Diagnostic probe screen (navigation + route, no params). */
export type DiagnosticScreenProps = NativeStackScreenProps<RootStackParamList, 'Diagnostic'>;

/** Typed props for the Settings screen (navigation + route, no params). */
export type SettingsScreenProps = NativeStackScreenProps<RootStackParamList, 'Settings'>;

/** Typed props for the Logs screen (navigation + route, no params). */
export type LogsScreenProps = NativeStackScreenProps<RootStackParamList, 'Logs'>;

/** Typed props for the car health screen (SPEC 0046+: DTC, pre-ITV, used car, check). */
export type HealthScreenProps = NativeStackScreenProps<RootStackParamList, 'Health'>;

/** Typed props of the History body (SPEC 0072: a segment of the «Datos» tab). */
export type HistoryScreenProps = NativeStackScreenProps<RootStackParamList, 'Explorer'>;

/** Typed props of the En vivo list body (SPEC 0072: temporary segment of «Datos»). */
export type TelemetryAdvancedScreenProps = NativeStackScreenProps<RootStackParamList, 'Explorer'>;

/** Typed props for the History detail screen (UI step 3). */
export type HistoryDetailScreenProps = NativeStackScreenProps<RootStackParamList, 'HistoryDetail'>;

/** Typed props for the PID/DID explorer (UI step 4). */
export type ExplorerScreenProps = NativeStackScreenProps<RootStackParamList, 'Explorer'>;
