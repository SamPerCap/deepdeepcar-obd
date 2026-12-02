import React, { useCallback } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts, Orbitron_700Bold, Orbitron_800ExtraBold } from '@expo-google-fonts/orbitron';
import { JetBrainsMono_400Regular, JetBrainsMono_500Medium } from '@expo-google-fonts/jetbrains-mono';
import { RootNavigator } from '@/navigation/RootNavigator';
import { installGlobalErrorHandlers } from '@/services/global_error_handlers';
import { runStartupHousekeeping } from '@/services/app_startup';
import { AlertMonitor } from '@/hooks/useAlertMonitor';
import { InAppAlertBanner } from '@/components/InAppAlertBanner';

// Keep the splash visible while custom fonts load (SPEC 0025 RF2).
void SplashScreen.preventAutoHideAsync();
// SPEC 0054 RF7: errores no capturados y promesas rechazadas quedan en los logs.
installGlobalErrorHandlers();
// Auditoría 2026-11-29 R2: purga de logs al arrancar y volcado de la cola al ir a segundo plano.
runStartupHousekeeping();

/**
 * App root (SPEC 0008, D1; SPEC 0025 RF2 font loading). Loads the Revlink
 * typography (Orbitron display + JetBrains Mono data) before revealing the UI;
 * `fontError` is in the guard so a webfont failure still boots the app with the
 * native fallback instead of hanging on the splash. SafeAreaProvider wraps
 * NavigationContainer which hosts the root stack.
 */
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
        <NavigationContainer>
          <RootNavigator />
          {/* SPEC 0050: alertas en vivo mientras haya conexión, en cualquier pantalla. */}
          <AlertMonitor />
          {/* Auditoría P1-18: la alerta también se ve dentro de la app, con o sin permiso de notificaciones. */}
          <InAppAlertBanner />
        </NavigationContainer>
      </SafeAreaProvider>
    </View>
  );
}
