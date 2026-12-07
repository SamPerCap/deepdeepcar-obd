import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { Card } from '@/components/ui/Card';
import { MoreInfo } from '@/components/ui/MoreInfo';
import { useDeviceStore } from '@/store/device_store';
import { useDiscoveryStore } from '@/store/discovery_store';
import { useDrivingRestricted } from '@/store/driving_store';
import { startDiscovery } from '@/services/discovery_action';
import { LOCAL_VEHICLE_ID } from '@/config/vehicle';
import { loadDiscoveryReport, loadDiscoveryReports } from '@/services/discovery_repository';
import { otherEcusSummary } from '@/lib/discovered_code_view';
import { DRIVING_BLOCKED_MESSAGE } from '@/lib/driving_mode';
import { ecuName, ENGINE_ECU_ADDRESS } from '@/core/constants/ecu_names';
import { colors, fonts, radii, spacing, typography } from '@/theme/tokens';

/**
 * SPEC 0075 RF4 — «Detectar sensores de mi coche» (moved from Ajustes to Coche → Centralitas).
 * The run lives in `discovery_store` (via `startDiscovery`), so its progress survives a segment
 * switch; this card only shows it. Reloads the counts when a run finishes (`revision`).
 */
export function DiscoveryCard(): React.JSX.Element {
  const activeSession = useDeviceStore((s) => s.activeSession);
  const { running, progress, error, revision } = useDiscoveryStore();
  const driving = useDrivingRestricted(); // SPEC 0060: lifted by co-pilot mode
  const [found, setFound] = useState<number | null>(null);
  const [otherEcus, setOtherEcus] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    void loadDiscoveryReport(LOCAL_VEHICLE_ID, ENGINE_ECU_ADDRESS).then((r) => {
      if (r && mounted.current) setFound(r.codes.filter((c) => c.status === 'SUPPORTED').length);
    });
    void loadDiscoveryReports(LOCAL_VEHICLE_ID).then((reports) => {
      if (mounted.current) setOtherEcus(otherEcusSummary(reports));
    });
    return () => {
      mounted.current = false;
    };
  }, [revision]);

  const disabled = running || !activeSession || driving;
  return (
    <Card style={styles.card}>
      {found !== null ? (
        <View style={styles.summaryRow} accessible accessibilityLabel={found === 1 ? '1 sensor encontrado' : `${found} sensores encontrados`}>
          <Text testID="discovery-count" style={styles.summaryValue}>
            {found}
          </Text>
          <Text testID="discovery-summary" style={styles.summary}>
            {found === 1 ? 'sensor encontrado' : 'sensores encontrados'}
          </Text>
        </View>
      ) : null}
      {otherEcus ? (
        <Text testID="discovery-other-ecus" style={styles.note}>
          {otherEcus}
        </Text>
      ) : null}
      <PressableScale
        testID="discovery-button"
        accessibilityRole="button"
        accessibilityState={{ disabled, busy: running }}
        disabled={disabled}
        onPress={() => {
          if (activeSession) void startDiscovery(activeSession);
        }}
        style={[styles.button, disabled ? styles.buttonDisabled : null]}
      >
        <Text style={[styles.label, disabled ? styles.labelDisabled : null]}>{running ? 'Detectando sensores…' : 'Detectar sensores de mi coche'}</Text>
      </PressableScale>
      <MoreInfo testID="discovery-info">
        Pregunta a tu coche qué datos puede dar (temperatura, batería, revoluciones...). Tarda unos minutos y se hace en el móvil, sin Internet.
      </MoreInfo>
      {!activeSession ? (
        <Text testID="discovery-no-connection-note" style={styles.note}>
          Conecta el adaptador primero.
        </Text>
      ) : null}
      {driving ? (
        <Text testID="discovery-driving-note" style={styles.note}>
          {DRIVING_BLOCKED_MESSAGE}
        </Text>
      ) : null}
      {running && progress ? (
        <View testID="discovery-progress" style={styles.progress}>
          <Text testID="discovery-progress-label" style={styles.progressLabel}>
            {/* SPEC 0057: the counter restarts per ECU; name the ECU once past the engine. */}
            {`${progress.ecuAddress ? `${ecuName(progress.ecuAddress)}: ` : ''}Revisados ${progress.scanned} de ${progress.total} · ${progress.found} encontrados`}
          </Text>
        </View>
      ) : null}
      {error && !running ? (
        <Text testID="discovery-error" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.md },
  summaryRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  summaryValue: { color: colors.fg, fontFamily: fonts.mono, fontSize: typography.value },
  summary: { color: colors.muted, fontSize: typography.body },
  button: {
    backgroundColor: colors.accentDim,
    borderColor: colors.accentLine,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    padding: spacing.lg,
    alignItems: 'center'
  },
  buttonDisabled: { backgroundColor: colors.surface2, borderColor: colors.borderStrong },
  label: { color: colors.accent, fontFamily: fonts.display, fontSize: typography.body },
  labelDisabled: { color: colors.muted },
  note: { color: colors.muted, fontSize: typography.caption },
  progress: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.sm,
    padding: spacing.md
  },
  progressLabel: { color: colors.fg, fontFamily: fonts.mono, fontSize: typography.caption },
  error: { color: colors.danger, fontSize: typography.body }
});
