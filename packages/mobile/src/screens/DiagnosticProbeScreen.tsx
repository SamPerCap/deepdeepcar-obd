import React, { useState } from 'react';
import { View, Text, TextInput, StyleSheet, ActivityIndicator } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { useDeviceStore } from '@/store/device_store';
import { establishSession } from '@/services/connection_session';
import { releaseConnection } from '@/services/connection_supervisor';
import { withTransport } from '@/services/sensor_reader';
import { colors, spacing, radii, typography } from '@/theme/tokens';

const PROBE_DID = 'IDE00193';

/** IDE00193 raw-byte -> bar formula (packages/backend/src/infrastructure/odx_translator.ts, D2). */
function toPressureBar(raw: Buffer): number {
  return raw[0] * 0.5;
}

type ProbeState =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'success'; raw: string; bar: number }
  | { status: 'error'; message: string };

/**
 * RF7 hardware probe (SPEC 0024). Since Audit C3 it uses the active session
 * (or establishes it) and reads via withTransport. Connects for real over
 * ReactNativeBleBytePipe/Elm327DeviceConnector/UDSHandler and reads one DID
 * end-to-end -- the mobile equivalent of packages/backend's probe_vgate.ts.
 * Diagnostic-only screen, not part of the polished product UI.
 */
export function DiagnosticProbeScreen(): React.JSX.Element {
  const selectedDevice = useDeviceStore((state) => state.selectedDevice);
  const [address, setAddress] = useState(selectedDevice?.address ?? '');
  const [probe, setProbe] = useState<ProbeState>({ status: 'idle' });

  const handleProbe = async (): Promise<void> => {
    setProbe({ status: 'running' });
    try {
      // Audit C3: no private stack outside the mutex. If there is no session, it
      // connects like the rest of the app (supervised active session) and the read
      // goes through withTransport, serialized with live readings and alerts.
      if (!useDeviceStore.getState().activeSession) {
        const store = useDeviceStore.getState();
        store.setConnectionStatus('connecting');
        try {
          await releaseConnection(); // an automatic retry may be on the air
          const session = await establishSession(address);
          store.setActiveSession(session);
          store.setConnectedDeviceName(selectedDevice?.name ?? address);
          store.setConnectionStatus('connected');
        } catch (error) {
          store.setConnectionStatus('disconnected');
          throw error;
        }
      }
      const raw = await withTransport((s) => s.handler.readDataByIdentifier(PROBE_DID));
      setProbe({ status: 'success', raw: raw.toString('hex').toUpperCase(), bar: toPressureBar(raw) });
    } catch (error) {
      setProbe({ status: 'error', message: error instanceof Error ? error.message : 'Probe failed' });
    }
  };

  const isRunning = probe.status === 'running';

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Diagnóstico BLE (RF7)</Text>
      <Text style={styles.subtitle}>
        Conecta de verdad al Vgate y lee {PROBE_DID} ({'«Presión del refrigerante del aire acondicionado»'}) end-to-end.
      </Text>

      <Text style={styles.label}>Dirección BLE (MAC)</Text>
      <TextInput
        style={styles.input}
        value={address}
        onChangeText={setAddress}
        placeholder="AA:BB:CC:DD:EE:FF"
        placeholderTextColor={colors.muted}
        autoCapitalize="characters"
        editable={!isRunning}
      />

      <PressableScale
        testID="probe-button"
        style={[styles.probeButton, (isRunning || !address) && styles.probeButtonDisabled]}
        onPress={handleProbe}
        disabled={isRunning || !address}
      >
        <Text style={styles.probeButtonText}>{isRunning ? 'Leyendo…' : `Leer ${PROBE_DID}`}</Text>
      </PressableScale>

      {isRunning && <ActivityIndicator style={styles.spinner} />}

      {probe.status === 'success' && (
        <View style={styles.result} testID="probe-result">
          <Text style={styles.resultLabel}>Resultado</Text>
          <Text testID="probe-result-value" style={styles.resultValue}>
            {probe.bar} bar
          </Text>
          <Text testID="probe-result-raw" style={styles.resultRaw}>
            raw: {probe.raw}
          </Text>
        </View>
      )}

      {probe.status === 'error' && (
        <Text testID="probe-error" style={styles.error}>
          {probe.message}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: spacing.lg,
    backgroundColor: colors.bg
  },
  title: {
    fontSize: typography.valueCompact,
    fontWeight: 'bold',
    marginBottom: spacing.sm,
    color: colors.fg
  },
  subtitle: {
    color: colors.muted,
    marginBottom: spacing.xl
  },
  label: {
    fontSize: typography.caption,
    color: colors.muted,
    marginBottom: spacing.xs
  },
  input: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    marginBottom: spacing.lg,
    fontSize: typography.body,
    color: colors.fg,
    backgroundColor: colors.surface2
  },
  probeButton: {
    backgroundColor: colors.accentDim,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accentLine,
    paddingVertical: spacing.md,
    borderRadius: radii.md,
    alignItems: 'center'
  },
  probeButtonDisabled: {
    backgroundColor: colors.surface2,
    borderColor: colors.border
  },
  probeButtonText: {
    color: colors.accent,
    fontWeight: '600'
  },
  spinner: {
    marginTop: spacing.md
  },
  result: {
    marginTop: spacing.xl,
    padding: spacing.lg,
    borderRadius: radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.success,
    backgroundColor: colors.successDim
  },
  resultLabel: {
    fontSize: typography.caption,
    color: colors.success,
    marginBottom: spacing.xs
  },
  resultValue: {
    fontSize: typography.sectionTitle,
    fontWeight: 'bold',
    color: colors.fg
  },
  resultRaw: {
    fontSize: typography.caption,
    fontWeight: 'normal',
    color: colors.muted
  },
  error: {
    color: colors.danger,
    marginTop: spacing.lg
  }
});
