import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { colors, typography } from '@/theme/tokens';

export interface BooleanIndicatorProps {
  /** Raw reading; ON when value !== 0, OFF when 0. `null` (o NaN) = sin dato. */
  value: number | null;
  /** Optional label above the state (e.g. the sensor name). */
  label?: string;
}

/**
 * On/off view for BITFIELD sensors (SPEC 0008, D6). Pure presentational:
 * value !== 0 → 'ON' (green), value 0 → 'OFF' (grey). Estado SIN DATO
 * (value null o NaN) → '—' en gris: no se afirma OFF cuando el dispositivo
 * está desconectado (regla del proyecto: nunca datos simulados).
 * No classifyReading, no state, no data fetching.
 */
export function BooleanIndicator({ value, label }: BooleanIndicatorProps): React.JSX.Element {
  const hasData = value !== null && !Number.isNaN(value);
  const isOn = hasData && value !== 0;
  const state = hasData ? (isOn ? 'ON' : 'OFF') : '—';

  return (
    <View testID="boolean-indicator" style={styles.container}>
      {label !== undefined && <Text style={styles.label}>{label}</Text>}
      <View style={[styles.badge, { backgroundColor: isOn ? colors.success : colors.muted }]}>
        <Text testID="boolean-indicator-state" style={styles.state}>
          {state}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    marginVertical: 12
  },
  label: {
    fontSize: typography.body,
    marginBottom: 8,
    color: colors.fg
  },
  badge: {
    paddingVertical: 12,
    paddingHorizontal: 32,
    borderRadius: 8
  },
  state: {
    color: colors.bg,
    fontSize: typography.title,
    fontWeight: '700'
  }
});
