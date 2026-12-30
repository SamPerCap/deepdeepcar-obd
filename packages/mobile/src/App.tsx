import React, { useCallback, useEffect } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts, Orbitron_700Bold, Orbitron_800ExtraBold } from '@expo-google-fonts/orbitron';
import { JetBrainsMono_400Regular, JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono';
import { DrivingLock } from '@/components/DrivingLock';
import { RootNavigator } from '@/navigation/RootNavigator';
import { installGlobalErrorHandlers } from '@/services/global_error_handlers';
import { runStartupHousekeeping } from '@/services/app_startup';
import { AlertMonitor } from '@/hooks/useAlertMonitor';
import { InAppAlertBanner } from '@/components/InAppAlertBanner';
import { createRouteChangeDetector, type NavStateLike } from '@/lib/nav_log';
import { logInfo } from '@/lib/logger';
import { useKeepAwakeWhile } from '@/hooks/useKeepAwakeWhile';
import { useTripActive } from '@/store/trip_store';
import { installBackgroundSweep } from '@/services/did_sweep_background';

// Keep the splash visible while custom fonts load (SPEC 0025 RF2).
void SplashScreen.preventAutoHideAsync();
// SPEC 0054 RF7: uncaught errors and rejected promises end up in the logs.
installGlobalErrorHandlers();
// Audit 2026-11-29 R2: log purge at startup and queue flush when going to the background.
runStartupHousekeeping();
// SPEC 0064 RF6: every screen change is one log row (tag `nav`) in the diagnostics bundle.
const routeChanged = createRouteChangeDetector();
function logNavigation(state: NavStateLike | undefined): void {
  const route = routeChanged(state);
  if (route) logInfo('nav', 'screen', { ...route });
}

/**
 * App root (SPEC 0008, D1; SPEC 0025 RF2 font loading). Loads the Revlink
 * typography (Orbitron display + JetBrains Mono data) before revealing the UI;
 * `fontError` is in the guard so a webfont failure still boots the app with the
 * native fallback instead of hanging on the splash. SafeAreaProvider wraps
 * NavigationContainer which hosts the root stack.
 */
/** SPEC 0069: keeps the screen (and the JS thread) on while a trip is being logged, on any screen. */
/** SPEC 0071 RF1: the background DID sweep follows the connection for the app's whole life. */
function BackgroundSweep(): null {
  useEffect(() => installBackgroundSweep(), []);
  return null;
}

function TripKeepAwake(): null {
  useKeepAwakeWhile(useTripActive(), 'trip-log');
  return null;
}

export default function App(): React.JSX.Element | null {
  const [fontsLoaded, fontError] = useFonts({
    Orbitron_700Bold,
    Orbitron_800ExtraBold,
    JetBrainsMono_400Regular,
    JetBrainsMono_500Medium,
  });

  const onLayoutRootView = useCallback(async () => {
    if (fontsLoaded || fontError) {
      await SplashScreen.hideAsync();
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <View style={{ flex: 1 }} onLayout={onLayoutRootView}>
      <SafeAreaProvider>
        <NavigationContainer onStateChange={logNavigation}>
          {/* SPEC 0088: covers every screen while driving; alerts stay above it. */}
          <DrivingLock>
            <RootNavigator />
          </DrivingLock>
          {/* SPEC 0050: live alerts while connected, on any screen. */}
          <AlertMonitor />
          <TripKeepAwake />
          <BackgroundSweep />
          {/* Audit P1-18: the alert is also visible inside the app, with or without notification permission. */}
          <InAppAlertBanner />
        </NavigationContainer>
      </SafeAreaProvider>
    </View>
  );
}
