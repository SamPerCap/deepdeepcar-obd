import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { VOLTAGE_PROFILES, type VoltageProfileId } from '@/core/constants/voltage_profiles';
import { useVehicleProfileStore } from '@/store/vehicle_profile_store';
import { colors, radii, spacing, touch, typography } from '@/theme/tokens';

const ORDER: readonly VoltageProfileId[] = ['smart_alternator', 'conventional'];

/** Auditoría P1-5 — elige los umbrales de tensión del chequeo y de las alertas. */
export function VoltageProfileSection(): React.JSX.Element {
  const selected = useVehicleProfileStore((s) => s.voltageProfileId);
  const setProfile = useVehicleProfileStore((s) => s.setVoltageProfile);
  return (
    <View testID="settings-voltage-profile" style={styles.section}>
      <Text style={styles.title}>Sistema de carga de la batería</Text>
      {ORDER.map((id) => {
        const p = VOLTAGE_PROFILES[id];
        const active = id === selected;
        return (
          <PressableScale
            key={id}
            testID={`settings-voltage-profile-${id}`}
            accessibilityRole="radio"
            accessibilityState={{ checked: active }}
            onPress={() => void setProfile(id)}
            style={[styles.option, active && styles.optionActive]}
          >
            <Text style={styles.label}>{active ? `● ${p.label}` : `○ ${p.label}`}</Text>
            <Text style={styles.note}>{p.description}</Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.sm },
  title: { color: colors.fg, fontSize: typography.body },
  option: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    minHeight: touch.minTarget,
    justifyContent: 'center'
  },
  optionActive: { borderColor: colors.accent },
  label: { color: colors.fg, fontSize: typography.body },
  note: { color: colors.muted, fontSize: typography.caption }
});
