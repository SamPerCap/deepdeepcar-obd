import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, ActivityIndicator } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { TripLogCard } from '@/components/TripLogCard';
import { useDeviceStore } from '@/store/device_store';
import { useHealthReportStore } from '@/store/health_report_store';
import { useConnection } from '@/hooks/useConnection';
import { useKeepAwakeWhile } from '@/hooks/useKeepAwakeWhile';
import { EcuSilentBanner } from '@/components/EcuSilentBanner';
import { VehicleInfoCard } from '@/components/VehicleInfoCard';
import { HealthCard } from '@/components/HealthCard';
import { ConnectionStagesCard } from '@/components/ConnectionStagesCard';
import { SweepSummaryLine } from '@/components/SweepSummaryLine';
import { AppHeader } from '@/components/AppHeader';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { cardStyle } from '@/components/ui/Card';
import { TelemetryWidgetGrid } from '@/components/TelemetryWidgetGrid';
import { QuickAccessSection } from '@/components/QuickAccessSection';
import { SensorsSummaryCard } from '@/components/SensorsSummaryCard';
import { useFavorites } from '@/hooks/useFavorites';
import { availablePresets, quickTileRefs, type QuickSelection } from '@/lib/quick_access';
import { usePinnedWidgets } from '@/hooks/usePinnedWidgets';
import { useLiveReadings } from '@/hooks/useLiveReadings';
import { useReadingHistory } from '@/hooks/useReadingHistory';
import { useIdentifiedCatalog } from '@/hooks/useIdentifiedCatalog';
import { usePollingActive } from '@/hooks/usePollingActive';
import { identifiedRef, isIdentified } from '@/lib/identify_codes';
import { vehicleFromVin, faultSummary, healthCardFromReading, HOME_HEALTH_REFS, type FaultState } from '@/lib/home_summary';
import { humanizeError } from '@/lib/humanize_error';
import { logError } from '@/lib/logger';
import { errorMeta } from '@/lib/error_meta';
import { quickRead } from '@/services/home_quick_read';
import { connectOffline } from '@/services/offline_connect';
import { DEMO_ADDRESS, simAddress } from '@/services/session_pipe_selector';
import { SCENARIOS } from '@/infrastructure/simulation/vehicle_model';
import { colors, spacing, radii, fonts, typography, touch, weights } from '@/theme/tokens';
import type { HomeScreenProps } from '@/navigation/types';

/** Health cards fed by standard PIDs (block C, U1). */
const HEALTH_CARD_DEFS = [
  { testID: 'health-card-battery', kind: 'battery', label: 'Tensión de batería', unit: 'V' },
  { testID: 'health-card-coolant', kind: 'coolant', label: 'Temperatura del refrigerante', unit: '°C' },
] as const;

/** State in words + icon, not color alone (U6, UI step 5b): Correcto / Revisar / Problema / No disponible. */
export const FAULT_STATE_WORD: Record<FaultState, string> = { unread: 'No disponible', ok: 'Correcto', attention: 'Revisar', problem: 'Problema' };
const FAULT_STATE_ICON: Record<FaultState, string> = { unread: '?', ok: '✓', attention: '!', problem: '✕' };
const FAULT_STATE_COLOR: Record<FaultState, string> = { unread: colors.muted, ok: colors.success, attention: colors.warn, problem: colors.danger };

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
 * Truthful Home (audit 2026-11-29, block C): vehicle by VIN, real state of
 * warning light/faults, health with real readings or «Sin datos», direct actions to
 * what is useful and «Probar sin adaptador» when there is no connection. Polling paused
 * without focus (`usePollingActive`, block B). Optional `navigation` for tests.
 */
export function HomeScreen({ navigation }: Partial<HomeScreenProps>): React.JSX.Element {
  const connectionStatus = useDeviceStore((state) => state.connectionStatus);
  const offlineDemo = useDeviceStore((state) => state.offlineDemo);
  const connectionProgress = useDeviceStore((state) => state.connectionProgress);
  const connected = connectionStatus === 'connected';
  const dtc = useHealthReportStore((s) => s.dtc);
  const milOn = useHealthReportStore((s) => s.milOn);
  const quickVin = useHealthReportStore((s) => s.vin);
  const usedCarVin = useHealthReportStore((s) => s.usedCar?.vin ?? null);
  const { reconnect } = useConnection();
  const { pinned, toggle } = usePinnedWidgets();
  const pollingActive = usePollingActive(); // R3: no polling without focus or in the background
  const { sensors, source } = useIdentifiedCatalog();
  const identifiedCount = sensors.filter(isIdentified).length;
  // SPEC 0058: quick access (favourites or a preset of what this car offers), polled with the rest.
  const { favorites, isFavorite, toggle: toggleFavorite } = useFavorites();
  const [quickSelection, setQuickSelection] = useState<QuickSelection>('favorites');
  const carRefs = useMemo(
    () => (source === 'discovery' ? sensors.filter(isIdentified).map(identifiedRef) : []),
    [sensors, source]
  );
  const presets = useMemo(() => availablePresets(carRefs), [carRefs]);
  const selection: QuickSelection = presets.some((p) => p.id === quickSelection) ? quickSelection : 'favorites';
  const quickTiles = useMemo(() => quickTileRefs(selection, favorites, carRefs), [selection, favorites, carRefs]);
  // One deduplicated tick for health + widgets + quick tiles (HOME_POLL_BUDGET, lib/quick_access.ts).
  const refs = useMemo(
    () => Array.from(new Set([...pinned, HOME_HEALTH_REFS.battery, HOME_HEALTH_REFS.coolant, ...quickTiles])),
    [pinned, quickTiles]
  );
  const readings = useLiveReadings(refs, undefined, undefined, pollingActive && connected);
  useKeepAwakeWhile(pollingActive && connected, 'live-home'); // screen off = JS suspended = gaps in a drive
  const history = useReadingHistory(pinned, readings);

  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSim, setShowSim] = useState(false);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    []
  );

  const vehicle = vehicleFromVin(quickVin ?? usedCarVin);
  const faults = faultSummary(dtc, milOn);

  const run = useCallback((tag: string, fn: () => Promise<unknown>) => {
    setError(null);
    setReading(true);
    fn()
      .catch((e: unknown) => {
        logError(`HomeScreen.${tag}`, 'action failed', errorMeta(e));
        if (mounted.current) setError(humanizeError(e));
      })
      .finally(() => mounted.current && setReading(false));
  }, []);

  /** UI step 5a: staged connection; the failure is explained by the stages card and Reintentar repeats the last attempt. */
  const lastAttempt = useRef<(() => void) | null>(null);
  const connect = useCallback((tag: string, fn: () => Promise<unknown>) => {
    const attempt = (): void => {
      setError(null);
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

  // UI step 7: when disconnected, «Conectar» goes first; when connected, the car status goes first.
  const statusSection = (
    <>
          <SectionHeader testID="home-section-status" icon="car-outline" title="Estado del coche" subtitle="Averías, batería y temperatura" />
          <View style={styles.stack}>
          <View
            testID="home-faults"
            accessibilityLabel={`Averías: ${FAULT_STATE_WORD[faults.state]}. ${faults.title}`}
            style={[cardStyle.card, styles.panel]}
          >
            <View style={styles.panelHeader}>
              <Text style={styles.panelTitle}>Averías y testigo de motor</Text>
              <Text testID="home-faults-state" style={[styles.stateWord, { color: FAULT_STATE_COLOR[faults.state] }]}>
                {`${FAULT_STATE_ICON[faults.state]} ${FAULT_STATE_WORD[faults.state]}`}
              </Text>
            </View>
            <Text testID="home-faults-title" style={styles.faultTitle}>
              {faults.title}
            </Text>
            <Text testID="home-faults-detail" style={styles.muted}>
              {faults.detail}
            </Text>
            {error ? (
              <Text testID="home-error" style={styles.error}>
                {error}
              </Text>
            ) : null}
          </View>

          {HEALTH_CARD_DEFS.map((def) => {
            const card = healthCardFromReading(def.kind, readings[HOME_HEALTH_REFS[def.kind]]);
            return <HealthCard key={def.testID} testID={def.testID} label={def.label} unit={def.unit} state={card.state} value={card.value} fraction={card.fraction} />;
          })}

          </View>
    </>
  );
  const actionsSection = (
    <>
          <SectionHeader testID="home-section-actions" icon="flash-outline" title={connected ? 'Comprobar' : 'Conectar'} subtitle={connected ? 'Lecturas rápidas del coche' : 'Con adaptador o en modo demo'} />
          {showStages && connectionProgress ? (
            <ConnectionStagesCard
              progress={connectionProgress}
              onRetry={connectionProgress.failure != null ? () => (lastAttempt.current ?? (() => void reconnect()))() : undefined}
            />
          ) : null}

          {connected ? (
            <View testID="home-actions" style={styles.actions}>
              <ActionButton
                testID="home-action-read-faults"
                label={reading ? 'Leyendo…' : 'Leer averías'}
                sub="Testigo, códigos de avería y VIN en unos segundos"
                primary
                disabled={reading}
                onPress={() => run('quickRead', quickRead)}
              />
              <ActionButton testID="home-action-health-check" label="Chequeo de 2 min" sub="Batería, carga, termostato y mezcla" onPress={() => navigation?.navigate('Health', { segment: 'health' })} />
              <ActionButton testID="home-action-used-car" label="Revisar coche de segunda mano" sub="Borrados recientes, monitores y VIN" onPress={() => navigation?.navigate('Health', { segment: 'health' })} />
              {reading ? <ActivityIndicator color={colors.accent} /> : null}
            </View>
          ) : (
            <View testID="home-actions" style={styles.actions}>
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
                sub="Coche de demostración: los datos no son de tu coche"
                disabled={connectionStatus === 'connecting'}
                onPress={() => connect('demo', () => connectOffline(DEMO_ADDRESS, 'Demo (replay)'))}
              />
              <PressableScale testID="home-toggle-sim" accessibilityRole="button" onPress={() => setShowSim((v) => !v)}>
                <Text style={styles.link}>{showSim ? 'Ocultar escenarios del simulador' : 'Más escenarios (simulador con averías)'}</Text>
              </PressableScale>
              {showSim
                ? Object.values(SCENARIOS).map((sc) => (
                    <ActionButton
                      key={sc.id}
                      testID={`home-sim-${sc.id}`}
                      label={sc.label}
                      sub={sc.expect}
                      disabled={connectionStatus === 'connecting'}
                      onPress={() => connect('sim', () => connectOffline(simAddress(sc.id), `Simulador · ${sc.label}`))}
                    />
                  ))
                : null}
            </View>
          )}
    </>
  );

  return (
    <View testID="home-screen" style={styles.screen}>
      <AppHeader connectionStatus={connectionStatus} demo={connected && offlineDemo} />
      <EcuSilentBanner />
      <ScrollView testID="home-scroll" contentContainerStyle={styles.scroll}>
        <VehicleInfoCard
          vehicle={vehicle.title}
          platform={vehicle.subtitle}
          platformLabel="Identificación"
          showWireframe={vehicle.make === 'SEAT'}
          connectionStatus={connectionStatus}
        />
        <TripLogCard />
        <SweepSummaryLine />

        {connected ? statusSection : actionsSection}
        {connected ? actionsSection : statusSection}
        <SectionHeader testID="home-section-quick" icon="star-outline" title="Acceso rápido" subtitle="Tus favoritos o un grupo de datos con un toque" />
        <QuickAccessSection
          selection={selection}
          onSelect={setQuickSelection}
          presets={presets}
          tiles={quickTiles}
          readings={readings}
          connected={connected}
          isFavorite={isFavorite}
          onToggleFavorite={toggleFavorite}
          onOpenSensor={(ref) => navigation?.navigate('Dashboard', { ref })}
          onSeeFavorites={() => navigation?.navigate('Explorer', { filter: 'favorites', segment: 'sensors' })}
        />
        <SectionHeader testID="home-section-sensors" icon="list-outline" title="Sensores" subtitle="Todo lo que ofrece tu coche, con su estado" />
        <SensorsSummaryCard onOpen={(filter) => navigation?.navigate('Explorer', filter ? { filter, segment: 'sensors' } : { segment: 'sensors' })} />
        <SectionHeader testID="home-section-live" icon="speedometer-outline" title="Datos en vivo" subtitle="Tus indicadores fijados y los sensores" />
        <View style={styles.stack}>
        <TelemetryWidgetGrid
          pinned={pinned}
          readings={readings}
          history={history}
          onUnpin={toggle}
          onAddPress={() => navigation?.navigate('Explorer', { segment: 'sensors' })}
          onOpen={(ref) => navigation?.navigate('Dashboard', { ref })}
        />

        <View testID="home-sensor-catalog" style={[cardStyle.card, styles.panel]}>
          <View style={styles.panelHeader}>
            <Text style={styles.panelTitle}>Sensores del vehículo</Text>
            <Text testID="home-sensor-catalog-count" style={styles.count}>
              {identifiedCount}
            </Text>
          </View>
          {source === 'fallback' ? (
            <Text testID="home-discovery-notice" style={styles.muted}>
              Lista de ejemplo. Descubre los sensores de tu coche desde Ajustes (con el adaptador conectado).
            </Text>
          ) : null}
          <ActionButton testID="home-open-telemetry" label="Ver telemetría en vivo" primary onPress={() => navigation?.navigate('Explorer', { segment: 'sensors' })} />
        </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  scroll: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
  },
  stack: {
    gap: spacing.lg,
  },
  actions: {
    gap: spacing.md,
  },
  action: {
    borderRadius: radii.md,
    padding: spacing.xl,
    minHeight: touch.minTarget,
    borderWidth: StyleSheet.hairlineWidth,
  },
  actionPrimary: {
    backgroundColor: colors.accentDim,
    borderColor: colors.accentLine,
  },
  actionPrimaryLabel: {
    color: colors.accent,
    fontSize: typography.cardTitle,
    fontWeight: weights.cardTitle,
  },
  actionGhost: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
  },
  actionGhostLabel: {
    color: colors.fg,
    fontSize: typography.cardTitle,
    fontWeight: weights.cardTitle,
  },
  actionDisabled: {
    backgroundColor: colors.surface2,
    borderColor: colors.borderStrong,
  },
  actionSub: {
    color: colors.muted,
    fontSize: typography.caption,
    marginTop: spacing.xs,
  },
  panel: {
    gap: spacing.sm,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  panelTitle: {
    color: colors.muted,
    fontSize: typography.caption,
    flexShrink: 1,
  },
  stateWord: {
    fontSize: typography.body,
    fontWeight: '700',
  },
  faultTitle: {
    color: colors.fg,
    fontSize: typography.sectionTitle,
    fontWeight: weights.sectionTitle,
  },
  count: {
    color: colors.fg,
    fontFamily: fonts.mono,
    fontSize: typography.value,
  },
  muted: {
    color: colors.muted,
    fontSize: typography.caption,
  },
  error: {
    color: colors.danger,
    fontSize: typography.body,
  },
  link: {
    color: colors.accent,
    fontSize: typography.body,
    minHeight: touch.minTarget,
    textAlignVertical: 'center',
  },
});
