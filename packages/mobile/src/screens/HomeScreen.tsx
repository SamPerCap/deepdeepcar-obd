import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { TripLogCard } from '@/components/TripLogCard';
import { useDeviceStore } from '@/store/device_store';
import { useHealthReportStore } from '@/store/health_report_store';
import { useDrivingRestricted } from '@/store/driving_store';
import { useConnection } from '@/hooks/useConnection';
import { useKeepAwakeWhile } from '@/hooks/useKeepAwakeWhile';
import { EcuSilentBanner } from '@/components/EcuSilentBanner';
import { ConnectionStagesCard } from '@/components/ConnectionStagesCard';
import { SweepSummaryLine } from '@/components/SweepSummaryLine';
import { AppHeader } from '@/components/AppHeader';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { cardStyle } from '@/components/ui/Card';
import { TelemetryWidgetGrid } from '@/components/TelemetryWidgetGrid';
import { QuickAccessSection } from '@/components/QuickAccessSection';
import { DrivingPanel } from '@/components/DrivingPanel';
import { HEALTH_STATUS_ICONS, HEALTH_STATUS_LABELS } from '@/components/HealthCard';
import { useLivePins } from '@/hooks/useLivePins';
import { availablePresets, quickTileRefs, type QuickSelection } from '@/lib/quick_access';
import { useLiveReadings } from '@/hooks/useLiveReadings';
import { useReadingHistory } from '@/hooks/useReadingHistory';
import { useIdentifiedCatalog } from '@/hooks/useIdentifiedCatalog';
import { usePollingActive } from '@/hooks/usePollingActive';
import { identifiedRef, isIdentified } from '@/lib/identify_codes';
import { faultSummary, healthCardFromReading, HOME_HEALTH_REFS, type FaultState } from '@/lib/home_summary';
import { logError } from '@/lib/logger';
import { errorMeta } from '@/lib/error_meta';
import { connectOffline } from '@/services/offline_connect';
import { DEMO_ADDRESS } from '@/services/session_pipe_selector';
import { colors, spacing, radii, typography, touch, weights } from '@/theme/tokens';
import type { HomeScreenProps } from '@/navigation/types';

/** State in words + icon, not color alone (U6, UI step 5b): Correcto / Revisar / Problema / No disponible. */
export const FAULT_STATE_WORD: Record<FaultState, string> = { unread: 'No disponible', ok: 'Correcto', attention: 'Revisar', problem: 'Problema' };
const FAULT_STATE_ICON: Record<FaultState, string> = { unread: '?', ok: '✓', attention: '!', problem: '✕' };
const FAULT_STATE_COLOR: Record<FaultState, string> = { unread: colors.muted, ok: colors.success, attention: colors.warn, problem: colors.danger };

/** Status line values: battery and coolant (the 2 health refs of HOME_POLL_BUDGET). */
const HEALTH_LINE = [
  { kind: 'battery', label: 'Batería', unit: 'V' },
  { kind: 'coolant', label: 'Refrigerante', unit: '°C' }
] as const;

function ActionButton({ testID, label, sub, onPress, primary = false, disabled = false }: {
  testID: string;
  label: string;
  sub?: string;
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
}): React.JSX.Element {
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.action, primary ? styles.actionPrimary : styles.actionGhost, disabled && styles.actionDisabled]}
    >
      <Text style={primary ? styles.actionPrimaryLabel : styles.actionGhostLabel}>{label}</Text>
      {sub ? <Text style={styles.actionSub}>{sub}</Text> : null}
    </PressableScale>
  );
}

/**
 * SPEC 0074 — «En vivo» (route `Home`): what the car is doing now, the only tab designed for
 * driving (R8). Connected: status line, trip card and the pinned sensors (large widgets + small
 * tiles) in one `useLiveReadings` call within HOME_POLL_BUDGET. Disconnected: one connect card.
 * Driving (not co-pilot): the driving panel (its own ≤ 3-ref loop) and the trip card; this
 * screen's loop is off so there is never a second one. Optional `navigation` for tests.
 */
export function HomeScreen({ navigation }: Partial<HomeScreenProps>): React.JSX.Element {
  const connectionStatus = useDeviceStore((state) => state.connectionStatus);
  const offlineDemo = useDeviceStore((state) => state.offlineDemo);
  const connectionProgress = useDeviceStore((state) => state.connectionProgress);
  const connected = connectionStatus === 'connected';
  const restricted = useDrivingRestricted();
  const dtc = useHealthReportStore((s) => s.dtc);
  const milOn = useHealthReportStore((s) => s.milOn);
  const { reconnect } = useConnection();
  const { large, small, sizeOf, toggleSmall } = useLivePins();
  const pollingActive = usePollingActive(); // R3: no polling without focus or in the background
  const { sensors, source } = useIdentifiedCatalog();
  const [quickSelection, setQuickSelection] = useState<QuickSelection>('favorites');
  const carRefs = useMemo(
    () => (source === 'discovery' ? sensors.filter(isIdentified).map(identifiedRef) : []),
    [sensors, source]
  );
  const presets = useMemo(() => availablePresets(carRefs), [carRefs]);
  const selection: QuickSelection = presets.some((p) => p.id === quickSelection) ? quickSelection : 'favorites';
  const quickTiles = useMemo(() => quickTileRefs(selection, small, carRefs), [selection, small, carRefs]);
  // One deduplicated tick for health + large + small pins (HOME_POLL_BUDGET, lib/quick_access.ts).
  const refs = useMemo(
    () => Array.from(new Set([...large, HOME_HEALTH_REFS.battery, HOME_HEALTH_REFS.coolant, ...quickTiles])),
    [large, quickTiles]
  );
  const polling = pollingActive && connected && !restricted;
  const readings = useLiveReadings(refs, undefined, undefined, polling);
  useKeepAwakeWhile(polling, 'live-home'); // screen off = JS suspended = gaps in a drive
  const history = useReadingHistory(large, readings);
  const faults = faultSummary(dtc, milOn);

  /** UI step 5a: staged connection; the failure is explained by the stages card and Reintentar repeats the last attempt. */
  const lastAttempt = useRef<(() => void) | null>(null);
  const connect = useCallback((tag: string, fn: () => Promise<unknown>) => {
    const attempt = (): void => {
      const fail = (e: unknown): void => logError(`HomeScreen.${tag}`, 'connect failed', errorMeta(e));
      try {
        Promise.resolve(fn()).catch(fail);
      } catch (e) {
        fail(e);
      }
    };
    lastAttempt.current = attempt;
    attempt();
  }, []);
  const showStages = connectionProgress !== null && (connectionStatus === 'connecting' || connectionProgress.failure != null);
  const header = <AppHeader connectionStatus={connectionStatus} demo={connected && offlineDemo} />;

  if (restricted) {
    return (
      <View testID="home-screen" style={styles.screen}>
        {header}
        <DrivingPanel />
        <View style={styles.drivingTrip}>
          <TripLogCard />
        </View>
      </View>
    );
  }

  const healthLine = HEALTH_LINE.map((h) => {
    const card = healthCardFromReading(h.kind, readings[HOME_HEALTH_REFS[h.kind]]);
    const value = card.value === undefined ? '—' : `${card.value} ${h.unit}`;
    // U6: a value out of range says so in words (the old health cards did); «Correcto» stays implicit.
    const flag = card.state === 'warn' || card.state === 'danger' ? ` ${HEALTH_STATUS_ICONS[card.state]} ${HEALTH_STATUS_LABELS[card.state]}` : '';
    const color = card.state === 'danger' ? colors.danger : card.state === 'warn' ? colors.warn : colors.muted;
    return { ...h, text: `${value}${flag}`, color };
  });

  const statusLine = (
    <PressableScale
      testID="live-status"
      accessibilityRole="button"
      accessibilityLabel={`Averías: ${FAULT_STATE_WORD[faults.state]}. ${faults.title}. ${healthLine.map((h) => `${h.label} ${h.text}`).join(', ')}. Abrir Coche`}
      onPress={() => navigation?.navigate('Health', { segment: 'faults' })}
      style={[cardStyle.card, styles.status]}
    >
      <View style={styles.statusRow}>
        <Text testID="home-faults-state" style={[styles.stateWord, { color: FAULT_STATE_COLOR[faults.state] }]}>
          {`${FAULT_STATE_ICON[faults.state]} ${FAULT_STATE_WORD[faults.state]}`}
        </Text>
        <Text testID="home-faults-title" style={styles.statusTitle} numberOfLines={1}>
          {faults.title}
        </Text>
        <Text style={styles.chevron}>›</Text>
      </View>
      <View style={styles.statusRow}>
        {healthLine.map((h) => (
          <Text key={h.kind} testID={`live-health-${h.kind}`} style={[styles.muted, { color: h.color }]}>
            {`${h.label} ${h.text}`}
          </Text>
        ))}
      </View>
    </PressableScale>
  );

  const connectCard = (
    <View testID="home-connect" style={styles.actions}>
      <SectionHeader testID="home-section-actions" icon="flash-outline" title="Conectar" subtitle="Con adaptador o en modo demo" first />
      {showStages && connectionProgress ? (
        <ConnectionStagesCard
          progress={connectionProgress}
          onRetry={connectionProgress.failure != null ? () => (lastAttempt.current ?? (() => void reconnect()))() : undefined}
        />
      ) : null}
      <ActionButton
        testID="home-action-connect"
        label={connectionStatus === 'connecting' ? 'Conectando…' : 'Conectar adaptador'}
        sub="Reintenta con el último adaptador guardado"
        primary
        disabled={connectionStatus === 'connecting'}
        onPress={() => connect('reconnect', reconnect)}
      />
      <ActionButton testID="home-action-pair" label="Emparejar un adaptador" sub="Busca y conecta un adaptador OBD-II Bluetooth" onPress={() => navigation?.navigate('Devices')} />
      <ActionButton
        testID="home-action-try-demo"
        label="Probar sin adaptador"
        sub="Coche de demostración: los datos no son de tu coche. Más escenarios en Ajustes."
        disabled={connectionStatus === 'connecting'}
        onPress={() => connect('demo', () => connectOffline(DEMO_ADDRESS, 'Demo (replay)'))}
      />
    </View>
  );

  return (
    <View testID="home-screen" style={styles.screen}>
      {header}
      <EcuSilentBanner />
      <ScrollView testID="home-scroll" contentContainerStyle={styles.scroll}>
        <SweepSummaryLine />
        {source === 'fallback' ? (
          <Text testID="home-discovery-notice" style={[styles.muted, styles.notice]}>
            Datos de ejemplo: detecta los sensores de tu coche con el adaptador conectado.
          </Text>
        ) : null}
        {connected ? (
          <View style={styles.stack}>
            {statusLine}
            <TripLogCard />
            <SectionHeader testID="home-section-live" icon="pin-outline" title="Fijados en En vivo" subtitle="Grandes con gráfica; pequeños con su valor" />
            <TelemetryWidgetGrid
              pinned={large}
              readings={readings}
              history={history}
              onUnpin={toggleSmall}
              onAddPress={() => navigation?.navigate('Explorer', { segment: 'sensors' })}
              onOpen={(ref) => navigation?.navigate('Dashboard', { ref })}
            />
            <QuickAccessSection
              selection={selection}
              onSelect={setQuickSelection}
              presets={presets}
              tiles={quickTiles}
              readings={readings}
              connected={connected}
              isPinned={(ref) => sizeOf(ref) !== undefined}
              onTogglePin={toggleSmall}
              onOpenSensor={(ref) => navigation?.navigate('Dashboard', { ref })}
              onSeeAll={() => navigation?.navigate('Explorer', { filter: 'favorites', segment: 'sensors' })}
            />
          </View>
        ) : (
          connectCard
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: spacing.lg, paddingBottom: spacing.xxxl },
  stack: { gap: spacing.lg },
  drivingTrip: { padding: spacing.lg },
  actions: { gap: spacing.md },
  action: { borderRadius: radii.md, padding: spacing.xl, minHeight: touch.minTarget, borderWidth: StyleSheet.hairlineWidth },
  actionPrimary: { backgroundColor: colors.accentDim, borderColor: colors.accentLine },
  actionPrimaryLabel: { color: colors.accent, fontSize: typography.cardTitle, fontWeight: weights.cardTitle },
  actionGhost: { backgroundColor: colors.surface, borderColor: colors.border },
  actionGhostLabel: { color: colors.fg, fontSize: typography.cardTitle, fontWeight: weights.cardTitle },
  actionDisabled: { backgroundColor: colors.surface2, borderColor: colors.borderStrong },
  actionSub: { color: colors.muted, fontSize: typography.caption, marginTop: spacing.xs },
  status: { gap: spacing.xs, minHeight: touch.minTarget },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  stateWord: { fontSize: typography.body, fontWeight: '700' },
  statusTitle: { flex: 1, color: colors.fg, fontSize: typography.body },
  chevron: { color: colors.muted, fontSize: typography.sectionTitle },
  muted: { color: colors.muted, fontSize: typography.caption },
  notice: { marginBottom: spacing.md }
});
