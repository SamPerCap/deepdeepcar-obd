import React, { useCallback, useState, useEffect, useRef } from 'react';
import { Text, StyleSheet, ScrollView, View } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import { readCodeByRef } from '@/services/sensor_reader';
import { useAutoRefresh } from '@/hooks/useAutoRefresh';
import { useSensorHistory } from '@/hooks/useSensorHistory';
import { pushReading } from '@/lib/sensor_status';
import { DEFAULT_PINNED, getDisplayMeta, readingTraffic, type ResolvedDisplayMeta, type SensorCatalogEntry } from '@/lib/sensor_display_catalog';
import { trafficBadge } from '@/lib/status_badge';
import { Gauge } from '@/components/Gauge';
import { AlertBanner } from '@/components/AlertBanner';
import { LineChart } from '@/components/LineChart';
import { BooleanIndicator } from '@/components/BooleanIndicator';
import { SensorValueView, isTextualViz } from '@/components/SensorValueView';
import type { DashboardScreenProps } from '@/navigation/types';
import { colors, spacing, radii, typography } from '@/theme/tokens';
import { usePollingActive } from '@/hooks/usePollingActive';
import { useFavorites } from '@/hooks/useFavorites';
import { FavoriteStar } from '@/components/FavoriteStar';
import { parseSensorKey } from '@/core/value_objects/sensor_definition';
import { SensorDetailInfo } from '@/components/SensorDetailInfo';
import { fuelCompanion } from '@/lib/fuel_crosscheck';
import type { ReadSlot } from '@/lib/explorer_view';

/**
 * Props: either full navigation props (from the stack) or a bare override for
 * tests/embedding. All optional → `<DashboardScreen />` still mounts (0006/0007
 * retro-compat, D4). `sensor` is the legacy VAG entry (ref = sensor.did);
 * `sensorRef` is a direct ref override ('PID:0C'), not named `ref` (React-reserved).
 */
type Props = Partial<DashboardScreenProps> & {
  sensor?: SensorCatalogEntry;
  sensorRef?: string;
};

/** Reconnect button shown when the last fetch failed (503/network). */
function ReconnectButton({ onPress }: { onPress: () => void }): React.JSX.Element {
  return (
    <PressableScale testID="reconnect-button" style={styles.reconnect} onPress={onPress}>
      <Text style={styles.reconnectText}>Reconectar</Text>
    </PressableScale>
  );
}

/**
 * LINEAR render: gauge (shows the value; no duplicated text) + catalog threshold status
 * + alert + chart. No thresholds -> «No disponible», never «Correcto».
 */
function LinearView({ reading, history, sensor }: LinearViewProps): React.JSX.Element {
  const min = sensor.min ?? 0;
  const max = sensor.max ?? 0;
  // SPEC 0068 RF4: the dial uses the physical display range; the chart keeps min/max as hard limits.
  const dialMin = sensor.displayMin ?? min;
  const dialMax = sensor.gaugeMax ?? sensor.displayMax ?? max;
  const traffic = readingTraffic(sensor, reading?.value);
  const badge = trafficBadge(traffic);
  const unit = reading?.unit ?? sensor.unit;
  return (
    <>
      <Gauge value={reading ? reading.value : null} min={dialMin} max={dialMax} unit={unit} thresholds={sensor.thresholds} />
      <View style={styles.statusRow} accessibilityLabel={`Estado: ${badge.word}`}>
        <Text style={[styles.statusIcon, { color: badge.color }]}>{badge.icon}</Text>
        <Text testID="sensor-status" style={styles.status}>
          Estado: {badge.word}
        </Text>
      </View>
      <AlertBanner
        visible={traffic === 'red' || traffic === 'amber'}
        message={traffic === 'red' ? 'Lectura en zona de peligro' : 'Lectura fuera del rango normal'}
        severity={traffic === 'red' ? 'Error' : 'Warning'}
      />
      <LineChart points={history} min={max > min ? min : null} max={max > min ? max : null} unit={unit} thresholds={sensor.thresholds} interactive showStats />
    </>
  );
}

interface LinearViewProps {
  reading: SensorReadingResponseDTO | null;
  history: number[];
  sensor: ResolvedDisplayMeta;
}

/** BITFIELD render: on/off indicator + raw value (D6). No gauge/alert/classify. */
function BitfieldView({ reading, sensor }: BitfieldViewProps): React.JSX.Element {
  return (
    <>
      <BooleanIndicator value={reading ? reading.value : null} label={sensor.name} />
      <Text testID="sensor-value" style={styles.reading}>
        {reading ? `${reading.value} ${sensor.unit}` : 'Sin lectura'}
      </Text>
    </>
  );
}

interface BitfieldViewProps {
  reading: SensorReadingResponseDTO | null;
  sensor: SensorCatalogEntry;
}

/** RAW render (RF3): unidentified code → hex payload only, no gauge/chart/classify. */
function RawView({ reading, refLabel }: RawViewProps): React.JSX.Element {
  return (
    <>
      <Text testID="raw-ref" style={styles.status}>
        Código sin identificar: {refLabel}
      </Text>
      {reading?.rawHex ? (
        <Text testID="raw-payload" style={styles.reading}>
          {reading.rawHex}
        </Text>
      ) : (
        <Text testID="raw-empty" style={styles.reading}>
          Sin lectura
        </Text>
      )}
    </>
  );
}

interface RawViewProps {
  reading: SensorReadingResponseDTO | null;
  refLabel: string;
}

/**
 * Real-time detail dashboard (SPEC 0006 + 0008 + 0035 generalisation). Resolves
 * a canonical/legacy ref from an explicit prop, a direct `sensorRef` override,
 * the route param, or DEFAULT_PINNED[0] (PID:0C; was DID:0093 until the HVAC defaults were dropped) so a bare `<DashboardScreen />`
 * behaves exactly like 0006. Polls readCodeByRef(ref) every 500ms via
 * useAutoRefresh (mutex 0033) and branches boolean vs. numeric on the resolved
 * meta (getDisplayMeta): boolean → BitfieldView; numeric (gauge|line) →
 * LinearView (superset: gauge + chart, CA2); no meta → RawView (RF3). On a
 * fetch error it flips to disconnected + Reconnect (RF7).
 */
export function DashboardScreen(props: Props): React.JSX.Element {
  const ref: string =
    props.sensor?.did ?? props.sensorRef ?? props.route?.params?.ref ?? DEFAULT_PINNED[0];
  const meta = getDisplayMeta(ref);
  const [reading, setReading] = useState<SensorReadingResponseDTO | null>(null);
  const [history, setHistory] = useState<number[]>([]);
  const [connected, setConnected] = useState(true);
  // SPEC 0073: slots for the detail block (update rate, state) and the fuel companion.
  const [slot, setSlot] = useState<ReadSlot>(undefined);
  const [companionSlot, setCompanionSlot] = useState<ReadSlot>(undefined);
  const companion = fuelCompanion(ref);

  const { initialHistory, persist } = useSensorHistory();

  // Seed the in-memory buffer from disk once (offline history — CA2),
  // without clobbering live readings that may have already arrived.
  const seededRef = useRef(false);
  useEffect(() => {
    if (!seededRef.current && initialHistory.length > 0) {
      seededRef.current = true;
      setHistory(initialHistory);
    }
  }, [initialHistory]);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const r = await readCodeByRef(ref);
      const at = Date.now();
      setReading(r);
      setSlot((prev) => ({ ok: true, dto: r, at, prevAt: prev?.ok ? prev.at : undefined }));
      setHistory((prev) => pushReading(prev, r.value));
      persist(r); // fire-and-forget persistence, resilient (CA1/CA4)
      setConnected(true);
    } catch {
      setConnected(false);
    }
    // SPEC 0062 RF6 / 0073: the fuel detail compares engine and cluster litres, so both are read.
    if (companion) {
      try {
        const c = await readCodeByRef(companion);
        setCompanionSlot({ ok: true, dto: c, at: Date.now() });
      } catch {
        setCompanionSlot(undefined);
      }
    }
  }, [persist, ref, companion]);

  const pollingActive = usePollingActive(); // R3
  useAutoRefresh(refresh, 500, pollingActive);
  const { isFavorite, toggle: toggleFavorite } = useFavorites();

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
      <Text testID="dashboard-title" style={styles.title}>
        {meta?.name ?? ref}
      </Text>
      {/* SPEC 0058: star from the detail too (canonical refs only: legacy odxIds are not stored). */}
      {parseSensorKey(ref) ? (
        <View style={styles.star}>
          <FavoriteStar testID="dashboard-star" favorite={isFavorite(ref)} name={meta?.name ?? ref} onToggle={() => toggleFavorite(ref)} showLabel />
        </View>
      ) : null}
      {meta === undefined ? (
        <RawView reading={reading} refLabel={ref} />
      ) : meta.vizKind === 'boolean' ? (
        <BitfieldView reading={reading} sensor={meta} />
      ) : isTextualViz(meta.vizKind) ? (
        <View testID="sensor-text-view" style={styles.textView}>
          <SensorValueView testID="dashboard" spec={meta} value={reading ? reading.value : null} />
        </View>
      ) : (
        <LinearView reading={reading} history={history} sensor={meta} />
      )}
      {!connected && <ReconnectButton onPress={refresh} />}
      <SensorDetailInfo sensorRef={ref} slot={slot} companionSlot={companionSlot} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    backgroundColor: colors.bg
  },
  container: {
    padding: spacing.lg,
    alignItems: 'center'
  },
  star: {
    marginBottom: spacing.lg
  },
  textView: {
    alignSelf: 'stretch',
    marginVertical: spacing.lg
  },
  title: {
    fontSize: typography.valueCompact,
    fontWeight: 'bold',
    marginBottom: spacing.lg,
    color: colors.fg
  },
  reading: {
    fontSize: typography.cardTitle,
    marginTop: spacing.sm,
    color: colors.fg
  },
  status: {
    fontSize: typography.caption,
    color: colors.muted
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm
  },
  statusIcon: {
    fontSize: typography.body,
    fontWeight: '700'
  },
  reconnect: {
    backgroundColor: colors.accentDim,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.accentLine,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xxl,
    borderRadius: radii.md,
    marginTop: spacing.md
  },
  reconnectText: {
    color: colors.accent,
    fontWeight: '600'
  }
});
