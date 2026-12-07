import React from 'react';
import { View, StyleSheet } from 'react-native';
import type { DataSegment, ExplorerScreenProps } from '@/navigation/types';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useSegment } from '@/hooks/useSegment';
import { ExplorerScreen } from '@/screens/ExplorerScreen';
import { TelemetryAdvancedScreen } from '@/screens/TelemetryAdvancedScreen';
import { HistoryScreen } from '@/screens/HistoryScreen';
import { colors } from '@/theme/tokens';

/** SPEC 0072: segments of «Datos», in order (the first is the default). */
export const DATA_SEGMENTS: ReadonlyArray<{ key: DataSegment; label: string }> = [
  { key: 'sensors', label: 'Sensores' },
  { key: 'live', label: 'En vivo' },
  { key: 'history', label: 'Historial' },
];

/**
 * SPEC 0072 — «Datos» tab (`Explorer` route): a segmented control above one body at a time.
 * Only the active segment is mounted, so switching stops the previous body's polling exactly as
 * leaving a screen did. «En vivo» is temporary until SPEC 0073 merges both sensor lists.
 */
export function DataScreen(props: Partial<ExplorerScreenProps>): React.JSX.Element {
  const navigation = props.navigation;
  const [segment, select] = useSegment(DATA_SEGMENTS, props.route?.params?.segment, navigation?.setParams);

  return (
    <View testID="data-screen" style={styles.screen}>
      <SegmentedControl testID="data-segment" segments={DATA_SEGMENTS} value={segment} onChange={select} />
      <View style={styles.body}>
        {segment === 'sensors' ? <ExplorerScreen navigation={navigation} route={props.route} /> : null}
        {segment === 'live' ? <TelemetryAdvancedScreen navigation={navigation} onOpenSensors={() => select('sensors')} /> : null}
        {segment === 'history' ? <HistoryScreen navigation={navigation} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  body: { flex: 1 },
});
