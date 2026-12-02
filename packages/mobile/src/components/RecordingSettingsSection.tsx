import { cardStyle } from '@/components/ui/Card';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, Switch, StyleSheet } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { useDeviceStore } from '@/store/device_store';
import { connectOffline as connectOfflineSession } from '@/services/offline_connect';
import { humanizeError } from '@/lib/humanize_error';
import { errorMeta } from '@/lib/error_meta';
import { DEMO_ADDRESS, simAddress } from '@/services/session_pipe_selector';
import { SCENARIOS } from '@/infrastructure/simulation/vehicle_model';
import { logError } from '@/lib/logger';
import {
  getDemoMode,
  getRecordingEnabled,
  setDemoMode,
  setRecordingEnabled
} from '@/services/session_recording_repository';
import { colors, spacing, radii, typography } from '@/theme/tokens';

/**
 * SPEC 0044 — sección de Ajustes: «Grabar sesiones», «Modo demo» (+ conectar en
 * replay). La lista de grabaciones, su replay y «Exportar (anonimizada)» viven en Historial (UI paso 3).
 */
export function RecordingSettingsSection(): React.JSX.Element {
  const [recording, setRecording] = useState(false);
  const [demo, setDemo] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const mounted = useRef(true);
  const connectionStatus = useDeviceStore((s) => s.connectionStatus);

  const refresh = useCallback(async () => {
    try {
      const [rec, dem] = await Promise.all([getRecordingEnabled(), getDemoMode()]);
      if (!mounted.current) return;
      setRecording(rec);
      setDemo(dem);
    } catch (e) {
      logError('settings.recording', 'action failed', errorMeta(e));
      if (mounted.current) setMessage(humanizeError(e));
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => {
      mounted.current = false;
    };
  }, [refresh]);

  const run = (fn: () => Promise<void>) => async () => {
    try {
      setMessage(null);
      await fn();
    } catch (e) {
      logError('settings.recording', 'action failed', errorMeta(e));
      if (mounted.current) setMessage(humanizeError(e));
    }
    if (mounted.current) await refresh();
  };

  const connectOffline = (address: string, name: string) => run(() => connectOfflineSession(address, name));

  return (
    <View testID="recording-section" style={[cardStyle.card, styles.section]}>
      <View style={styles.row}>
        <Text style={styles.label}>Grabar sesiones</Text>
        <Switch testID="recording-toggle" value={recording} onValueChange={(v) => void run(() => setRecordingEnabled(v))()} />
      </View>
      <Text style={styles.muted}>Se aplica a partir de la próxima conexión. Las grabaciones, con su replay, están en Historial.</Text>
      <View style={styles.row}>
        <Text style={styles.label}>Modo demo (sin adaptador)</Text>
        <Switch testID="demo-toggle" value={demo} onValueChange={(v) => void run(() => setDemoMode(v))()} />
      </View>
      {demo && connectionStatus !== 'connected' ? (
        <PressableScale testID="demo-connect" accessibilityRole="button" onPress={() => void connectOffline(DEMO_ADDRESS, 'Demo (replay)')()} style={styles.button}>
          <Text style={styles.buttonLabel}>Conectar en modo demo</Text>
        </PressableScale>
      ) : null}
      {demo && connectionStatus !== 'connected' ? (
        <View testID="sim-section" style={{ gap: spacing.xs }}>
          <Text style={styles.label}>Simulador de ECU (motor 1.0 TSI simulado)</Text>
          {Object.values(SCENARIOS).map((sc) => (
            <PressableScale
              key={sc.id}
              testID={`sim-connect-${sc.id}`}
              accessibilityRole="button"
              onPress={() => void connectOffline(simAddress(sc.id), `Simulador · ${sc.label}`)()}
              style={styles.button}
            >
              <Text style={styles.buttonLabel}>{sc.label}</Text>
              <Text style={styles.muted}>{sc.expect}</Text>
            </PressableScale>
          ))}
        </View>
      ) : null}
      {message ? <Text style={styles.error}>{message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md },
  label: { color: colors.fg, fontSize: typography.body, flexShrink: 1 },
  muted: { color: colors.muted, fontSize: typography.caption },
  error: { color: colors.danger, fontSize: typography.body },
  button: {
    backgroundColor: colors.surface,
    borderColor: colors.accent,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.md,
    padding: spacing.md,
    alignItems: 'center'
  },
  buttonLabel: { color: colors.accent, fontSize: typography.body }
});
