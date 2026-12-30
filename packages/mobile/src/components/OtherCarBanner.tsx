import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { adoptCurrentVehicle } from '@/services/own_vehicle';
import { useDeviceStore } from '@/store/device_store';
import { errorMeta } from '@/lib/error_meta';
import { logError } from '@/lib/logger';
import { colors, radii, spacing, typography } from '@/theme/tokens';

/** The connected car's VIN is not the own car's: nothing is stored, unless the user says it is theirs. */
export function OtherCarBanner(): React.JSX.Element | null {
  const other = useDeviceStore((s) => Boolean(s.otherCarHash) && s.connectionStatus === 'connected');
  const [failed, setFailed] = useState(false);
  const adopt = useCallback(() => {
    setFailed(false);
    adoptCurrentVehicle().catch((e: unknown) => {
      logError('OtherCarBanner', 'adopt failed', errorMeta(e));
      setFailed(true);
    });
  }, []);
  if (!other) return null;
  return (
    <View testID="other-car-banner" accessibilityRole="alert" style={styles.banner}>
      <Text style={styles.title}>Otro coche conectado</Text>
      <Text style={styles.body}>Puedes leerlo, pero no se guardan sus datos para no mezclarlos con los de tu coche.</Text>
      {failed ? <Text style={styles.body}>No se pudo guardar. Inténtalo de nuevo.</Text> : null}
      <PressableScale testID="other-car-adopt" accessibilityRole="button" style={styles.button} onPress={adopt}>
        <Text style={styles.buttonText}>Es mi coche</Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: colors.warnDim,
    borderColor: colors.warn,
    borderWidth: 1,
    borderRadius: radii.md,
    padding: spacing.md,
    marginHorizontal: spacing.lg,
    marginTop: spacing.md
  },
  title: { color: colors.warn, fontSize: typography.body, fontWeight: '700' },
  body: { color: colors.fg, fontSize: typography.caption, marginTop: spacing.xs },
  button: { alignSelf: 'flex-start', paddingVertical: spacing.sm, marginTop: spacing.xs },
  buttonText: { color: colors.accent, fontSize: typography.body, fontWeight: '600' }
});
