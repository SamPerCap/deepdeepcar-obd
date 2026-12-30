import React, { useEffect } from 'react';
import { BackHandler, Keyboard, ScrollView, StyleSheet, View } from 'react-native';
import { AppHeader } from '@/components/AppHeader';
import { DrivingPanel } from '@/components/DrivingPanel';
import { TripLogCard } from '@/components/TripLogCard';
import { useDeviceStore } from '@/store/device_store';
import { useDrivingRestricted } from '@/store/driving_store';
import { colors, spacing } from '@/theme/tokens';

/** The only thing on screen while driving: header, co-pilot toggle, ≤ 3 values, trip start/stop. */
function DrivingLockScreen(): React.JSX.Element {
  const connectionStatus = useDeviceStore((s) => s.connectionStatus);
  const offlineDemo = useDeviceStore((s) => s.offlineDemo);

  useEffect(() => {
    Keyboard.dismiss();
    // Registered after the navigator's own listener, so it runs first: «back» does nothing.
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, []);

  return (
    <View testID="driving-lock" style={styles.lock}>
      <AppHeader connectionStatus={connectionStatus} demo={connectionStatus === 'connected' && offlineDemo} />
      {/* One scroll for both: with fixed heights the panel overflowed onto the co-pilot button and the trip card. */}
      <ScrollView testID="driving-scroll" contentContainerStyle={styles.scroll}>
        <DrivingPanel />
        <TripLogCard compact />
      </ScrollView>
    </View>
  );
}

/**
 * SPEC 0088 — while driving without co-pilot mode the whole app is covered: no tabs, links or
 * back. The navigator stays mounted underneath, so unlocking returns to the same screen and
 * work in progress is not cancelled. Screens under it do not poll (`usePollingActive`).
 */
export function DrivingLock({ children }: { children: React.ReactNode }): React.JSX.Element {
  const locked = useDrivingRestricted();
  return (
    <View style={styles.root}>
      <View testID="driving-lock-content" style={styles.root} importantForAccessibility={locked ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={locked}>
        {children}
      </View>
      {locked ? <DrivingLockScreen /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  lock: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.bg },
  scroll: { flexGrow: 1, padding: spacing.lg, gap: spacing.md }
});
