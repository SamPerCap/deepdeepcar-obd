import React, { useCallback, useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, FlatList, ScrollView, Modal, StyleSheet, type ViewToken } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import type { SensorReadingResponseDTO } from '@deepdeepcar/shared';
import type { TimedPoint } from '@/lib/sensor_status';
import { useReadingHistory } from '@/hooks/useReadingHistory';
import {
  ALL_CATEGORY,
  listCategories,
  filterByCategory,
  getDisplayMeta,
  pinButtonState,
  PIN_LABELS
} from '@/lib/sensor_display_catalog';
import { identifiedRef, isIdentified, type UnidentifiedSensor } from '@/lib/identify_codes';
import { sampleBytesHex } from '@/lib/discovered_code_view';
import { useIdentifiedCatalog } from '@/hooks/useIdentifiedCatalog';
import { usePinnedWidgets } from '@/hooks/usePinnedWidgets';
import { useFavorites } from '@/hooks/useFavorites';
import { FavoriteStar } from '@/components/FavoriteStar';
import { useLiveReadings } from '@/hooks/useLiveReadings';
import { TelemetryWidgetCard } from '@/components/TelemetryWidgetCard';
import { LineChart } from '@/components/LineChart';
import { colors, spacing, radii, fonts, typography, touch } from '@/theme/tokens';
import { useDrivingRestricted } from '@/store/driving_store';
import { CopilotToggle } from '@/components/CopilotToggle';
import type { TelemetryAdvancedScreenProps } from '@/navigation/types';
import { usePollingActive } from '@/hooks/usePollingActive';
import { useKeepAwakeWhile } from '@/hooks/useKeepAwakeWhile';
import { EcuSilentBanner } from '@/components/EcuSilentBanner';
import { useDeviceStore } from '@/store/device_store';
import { ExplorerEntry } from '@/components/ExplorerEntry';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { cardStyle } from '@/components/ui/Card';
import { meaningForRef } from '@/lib/sensor_meaning';
import { NO_SEARCH_MATCH, searchSensorRefs } from '@/lib/sensor_search';
import { readingText } from '@/lib/sensor_value_format';

const NO_POINTS: readonly TimedPoint[] = [];
const VIEWABILITY = { itemVisiblePercentThreshold: 20 };

/** Category filter chip. */
function FilterChip({ cat, active, onPress }: { cat: string; active: boolean; onPress: () => void }): React.JSX.Element {
  return (
    <PressableScale
      testID={`adv-filter-${cat}`}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.chip, active && styles.chipActive]}
    >
      <Text style={[styles.chipLabel, active && styles.chipLabelActive]}>{cat}</Text>
    </PressableScale>
  );
}

/** Row of a SUPPORTED code with no catalog entry (RF2): label + payload + chip. No viz or pinning. */
function UnknownRow({ sensor }: { sensor: UnidentifiedSensor }): React.JSX.Element {
  const base = `adv-unknown-${sensor.kind}-${sensor.code}`;
  return (
    <View testID={base} style={styles.unknownRow}>
      <Text testID={`${base}-label`} style={styles.unknownLabel}>
        {sensor.label}
      </Text>
      <Text testID={`${base}-payload`} style={styles.unknownPayload}>
        {sampleBytesHex(sensor.sampleBytes)}
      </Text>
      <Text testID={`${base}-status`} style={styles.unknownChip}>
        Sin identificar
      </Text>
    </View>
  );
}

/** Initial FlatList rows; also what is polled before the first visibility notice. */
export const INITIAL_ROWS = 6;
/** Values shown in driving mode (P1-17). */
export const DRIVING_VALUES = 3;

interface RowProps {
  sensorRef: string;
  reading: SensorReadingResponseDTO | null;
  history: readonly TimedPoint[] | undefined;
  pinState: ReturnType<typeof pinButtonState>;
  onOpen: (ref: string) => void;
  onExpand: (ref: string) => void;
  onToggle: (ref: string) => void;
  /** SPEC 0058: star = favourite (shared with Sensores, Dashboard and Home). */
  favorite: boolean;
  onToggleFavorite: (ref: string) => void;
}

/** Memoized row (P1-16): re-renders only if its reading, history or pinning changes. */
const SensorRow = React.memo(function SensorRow({ sensorRef: ref, reading, history, pinState: st, onOpen, onExpand, onToggle, favorite, onToggleFavorite }: RowProps): React.JSX.Element | null {
  const meta = getDisplayMeta(ref);
  if (!meta) return null;
  return (
    <View testID={`adv-row-${ref}`} style={[cardStyle.card, styles.row]}>
      <Text testID={`adv-row-${ref}-category`} style={styles.rowCategory}>
        {meta.category}
      </Text>
      <TelemetryWidgetCard testID={`adv-viz-${ref}`} meta={meta} reading={reading} history={history} onOpen={() => onOpen(ref)} />
      <View style={styles.rowActions}>
      {meta.vizKind === 'line' && (
        <PressableScale testID={`adv-expand-${ref}`} accessibilityRole="button" onPress={() => onExpand(ref)} style={styles.rowButton}>
          <Text style={styles.rowButtonLabel}>Ampliar</Text>
        </PressableScale>
      )}
      <PressableScale
        testID={`adv-pin-${ref}`}
        accessibilityRole="button"
        accessibilityState={{ disabled: st === 'limit', selected: st === 'pinned' }}
        disabled={st === 'limit'}
        onPress={() => onToggle(ref)}
        style={[styles.rowButton, st === 'limit' && styles.rowButtonDisabled]}
      >
        <Text style={[styles.rowButtonLabel, st === 'limit' && styles.rowButtonLabelDisabled]}>{PIN_LABELS[st]}</Text>
      </PressableScale>
      <FavoriteStar testID={`adv-star-${ref}`} favorite={favorite} name={meta.name} onToggle={() => onToggleFavorite(ref)} />
      </View>
    </View>
  );
});

/** P1-17: while driving, 2-3 large values and nothing else (no lists, filters or buttons). */
function DrivingView({ refs, readings }: { refs: readonly string[]; readings: Record<string, SensorReadingResponseDTO | null> }): React.JSX.Element {
  return (
    <View testID="adv-driving-view" style={styles.drivingView}>
      <Text style={styles.drivingNote}>Modo conducción: solo lo esencial. Para el coche para ver todo.</Text>
      {refs.map((ref) => {
        const meta = getDisplayMeta(ref);
        if (!meta) return null;
        const r = readings[ref];
        // SPEC 0068: gear «3ª», bit fields and counters read as words; numbers keep the large unit.
        const numeric = meta.vizKind === 'gauge' || meta.vizKind === 'line';
        const value = !r ? '—' : numeric ? r.value.toFixed(meta.decimals) : readingText(meta, r.value);
        const unit = numeric ? meta.unit : '';
        return (
          <View key={ref} testID={`adv-driving-${ref}`} style={styles.drivingItem} accessible accessibilityLabel={`${meta.name}: ${value}${unit ? ` ${unit}` : ''}`}>
            <Text style={styles.drivingName}>{meta.name}</Text>
            <Text testID={`adv-driving-${ref}-value`} style={styles.drivingValue}>
              {value}
              {unit ? <Text style={styles.drivingUnit}> {unit}</Text> : null}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/**
 * Catalog-driven advanced view (SPEC 0034, RF2): lists the vehicle's
 * sensors (useIdentifiedCatalog: persisted discovery x catalog 0032,
 * VAG fallback with notice) + category filter chips + pin/unpin
 * per row + chart modal for vizKind 'line' + section of unidentified
 * codes. Audit P1-16: FlatList, memoized rows and only visible rows are
 * polled. P1-17: while driving, driving view.
 */
export function TelemetryAdvancedScreen(_props?: Partial<TelemetryAdvancedScreenProps> & { onOpenSensors?: () => void }): React.JSX.Element {
  const [activeCat, setActiveCat] = useState<string>(ALL_CATEGORY);
  const [query, setQuery] = useState('');
  const [expandedRef, setExpandedRef] = useState<string | null>(null);
  const [viewable, setViewable] = useState<readonly string[]>([]);
  const { sensors, source } = useIdentifiedCatalog();
  const { pinned, toggle } = usePinnedWidgets();
  const { isFavorite, toggle: toggleFavorite } = useFavorites();
  const driving = useDrivingRestricted(); // SPEC 0060: lifted by co-pilot mode

  const identifiedRefs = useMemo(
    () => sensors.filter(isIdentified).map(identifiedRef),
    [sensors]
  );
  const unidentified = useMemo(() => sensors.filter((s): s is UnidentifiedSensor => !s.identified), [sensors]);
  const categories = useMemo(() => listCategories(identifiedRefs), [identifiedRefs]);
  // SPEC 0068 RF1: the search narrows the chosen category (same matcher as «Sensores»).
  const visibleRefs = useMemo(
    () => searchSensorRefs(filterByCategory(identifiedRefs, activeCat), query),
    [identifiedRefs, activeCat, query]
  );

  const drivingRefs = useMemo(() => {
    const pinnedKnown = pinned.filter((r) => identifiedRefs.includes(r));
    return (pinnedKnown.length > 0 ? pinnedKnown : identifiedRefs).slice(0, DRIVING_VALUES);
  }, [pinned, identifiedRefs]);

  // Only what is visible is polled (P1-16): visible rows, or the first ones until the first notice.
  const polledRefs = useMemo(() => {
    if (driving) return drivingRefs;
    const seen = viewable.filter((r) => visibleRefs.includes(r));
    return seen.length > 0 ? seen : visibleRefs.slice(0, INITIAL_ROWS);
  }, [driving, drivingRefs, viewable, visibleRefs]);

  const pollingActive = usePollingActive(); // R3
  const readings = useLiveReadings(polledRefs, undefined, undefined, pollingActive);
  const connected = useDeviceStore((s) => s.connectionStatus === 'connected');
  useKeepAwakeWhile(pollingActive && connected, 'live-telemetry'); // screen off = JS suspended = gaps in a drive
  const history = useReadingHistory(polledRefs, readings, 100);

  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    setViewable(viewableItems.map((v) => String(v.item)));
  }).current;

  const navigation = _props?.navigation;
  const openDashboard = useCallback((ref: string) => navigation?.navigate('Dashboard', { ref }), [navigation]);
  const renderItem = useCallback(
    ({ item }: { item: string }) => (
      <SensorRow
        sensorRef={item}
        reading={readings[item] ?? null}
        history={history[item]}
        pinState={pinButtonState(item, pinned)}
        onOpen={openDashboard}
        onExpand={setExpandedRef}
        onToggle={toggle}
        favorite={isFavorite(item)}
        onToggleFavorite={toggleFavorite}
      />
    ),
    [readings, history, pinned, openDashboard, toggle, isFavorite, toggleFavorite]
  );

  const expandedMeta = expandedRef ? getDisplayMeta(expandedRef) : undefined;
  const expandedMeaning = expandedRef ? meaningForRef(expandedRef) : undefined;

  if (driving) {
    return (
      <View testID="telemetry-advanced-screen" style={styles.screen}>
        <EcuSilentBanner />
        <CopilotToggle testID="adv-copilot" />
        <DrivingView refs={drivingRefs} readings={readings} />
      </View>
    );
  }

  return (
    <View testID="telemetry-advanced-screen" style={styles.screen}>
      <EcuSilentBanner />
      <CopilotToggle testID="adv-copilot" />
      <TextInput
        testID="adv-search"
        value={query}
        onChangeText={setQuery}
        placeholder="Buscar sensor: nombre, código, unidad o centralita"
        placeholderTextColor={colors.muted}
        autoCorrect={false}
        autoCapitalize="none"
        style={styles.search}
      />
      {/* UI step 7: filters in a scrollable row; they used to take a third of the screen. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filtersBar} contentContainerStyle={styles.filters}>
        <View testID="adv-filters" style={styles.filtersRow}>
          {categories.map((cat) => (
            <FilterChip key={cat} cat={cat} active={cat === activeCat} onPress={() => setActiveCat(cat)} />
          ))}
        </View>
      </ScrollView>
      <FlatList
        testID="adv-sensor-list"
        data={visibleRefs}
        keyExtractor={(ref) => ref}
        renderItem={renderItem}
        initialNumToRender={INITIAL_ROWS}
        windowSize={5}
        removeClippedSubviews
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={VIEWABILITY}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          query.trim() !== '' ? (
            <Text testID="adv-no-results" style={styles.notice}>
              {NO_SEARCH_MATCH}
            </Text>
          ) : null
        }
        ListHeaderComponent={
          <>
            <SectionHeader first icon="pulse-outline" title="Sensores" subtitle="Toca un valor para ver su detalle" />
            {source === 'fallback' ? (
              <Text testID="adv-discovery-notice" style={styles.notice}>
                Catálogo de ejemplo (VAG). Usa «Detectar sensores de mi coche» en Ajustes para ver los de tu coche.
              </Text>
            ) : null}
          </>
        }
        ListFooterComponent={
          <>
            {unidentified.length > 0 ? (
              <View testID="adv-unidentified-section" style={styles.unknownSection}>
                <SectionHeader icon="help-circle-outline" title="Sin identificar" subtitle="Responden, pero no están en el catálogo" />
                {unidentified.map((s) => (
                  <UnknownRow key={`${s.kind}:${s.code}`} sensor={s} />
                ))}
              </View>
            ) : null}
            <SectionHeader icon="list-outline" title="Más datos" subtitle="Todo lo que ofrece la centralita" />
            <ExplorerEntry testID="adv-open-explorer" onPress={() => _props?.onOpenSensors?.()} />
          </>
        }
      />
      {expandedRef !== null && expandedMeta && (
        <Modal testID="adv-chart-modal" visible transparent animationType="fade" onRequestClose={() => setExpandedRef(null)}>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>{expandedMeta.name}</Text>
              {expandedMeaning ? (
                <View testID="adv-chart-meaning" style={styles.modalMeaning}>
                  <Text style={styles.modalSummary}>{expandedMeaning.summary}</Text>
                  {expandedMeaning.normal !== undefined ? (
                    <Text style={styles.modalNormal}>Valor normal: {expandedMeaning.normal}</Text>
                  ) : null}
                </View>
              ) : null}
              <LineChart
                series={history[expandedRef] ?? NO_POINTS}
                width={340}
                height={260}
                min={expandedMeta.min}
                max={expandedMeta.max}
                unit={expandedMeta.unit}
                thresholds={expandedMeta.thresholds}
                interactive
                showStats
              />
              <PressableScale testID="adv-chart-close" accessibilityRole="button" onPress={() => setExpandedRef(null)} style={[styles.rowButton, styles.modalClose]}>
                <Text style={styles.rowButtonLabel}>Cerrar</Text>
              </PressableScale>
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.bg
  },
  search: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    minHeight: touch.minTarget,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.sm,
    color: colors.fg,
    fontSize: typography.body
  },
  filtersBar: {
    flexGrow: 0,
    flexShrink: 0,
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  filters: {
    padding: spacing.md,
    paddingHorizontal: spacing.lg
  },
  filtersRow: {
    flexDirection: 'row',
    gap: spacing.sm
  },
  chip: {
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.lg,
    minHeight: touch.minTarget,
    justifyContent: 'center'
  },
  chipActive: {
    backgroundColor: colors.accentDim,
    borderColor: colors.accentLine
  },
  chipLabel: {
    color: colors.muted,
    fontFamily: fonts.mono,
    fontSize: typography.caption
  },
  chipLabelActive: {
    color: colors.accent
  },
  list: {
    padding: spacing.lg,
    paddingBottom: spacing.xxxl,
    gap: spacing.lg
  },
  row: {
    gap: spacing.md
  },
  rowActions: {
    flexDirection: 'row',
    gap: spacing.sm
  },
  rowCategory: {
    color: colors.muted,
    fontFamily: fonts.mono,
    fontSize: typography.caption,
    letterSpacing: 1
  },
  rowButton: {
    backgroundColor: colors.surface2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radii.sm,
    minHeight: touch.minTarget,
    paddingHorizontal: spacing.lg,
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center'
  },
  rowButtonDisabled: {
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface
  },
  rowButtonLabel: {
    color: colors.fg,
    fontFamily: fonts.mono,
    fontSize: typography.body
  },
  rowButtonLabelDisabled: {
    color: colors.muted
  },
  drivingView: {
    flex: 1,
    padding: spacing.lg,
    gap: spacing.lg,
    justifyContent: 'center'
  },
  drivingNote: {
    color: colors.muted,
    fontFamily: fonts.body,
    fontSize: typography.body,
    textAlign: 'center'
  },
  drivingItem: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.lg,
    alignItems: 'center'
  },
  drivingName: {
    color: colors.muted,
    fontFamily: fonts.body,
    fontSize: typography.bodyLarge
  },
  drivingValue: {
    color: colors.fg,
    fontFamily: fonts.mono,
    fontSize: typography.valueLarge
  },
  drivingUnit: {
    color: colors.muted,
    fontSize: typography.title
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    padding: spacing.lg,
    gap: spacing.md
  },
  // rowButton's flexGrow (meant for rows) stretched Cerrar to the full modal height.
  modalClose: {
    flexGrow: 0
  },
  modalTitle: {
    color: colors.fg,
    fontSize: typography.cardTitle,
    fontWeight: '700'
  },
  modalMeaning: {
    gap: spacing.xs,
    maxWidth: 340
  },
  modalSummary: {
    color: colors.fg,
    fontFamily: fonts.body,
    fontSize: typography.caption
  },
  modalNormal: {
    color: colors.muted,
    fontFamily: fonts.body,
    fontSize: typography.caption
  },
  notice: {
    color: colors.muted,
    fontFamily: fonts.body,
    fontSize: typography.caption,
    marginBottom: spacing.md
  },
  unknownSection: {
    gap: spacing.sm
  },
  unknownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm
  },
  unknownLabel: {
    color: colors.fg,
    fontFamily: fonts.mono,
    fontSize: typography.caption
  },
  unknownPayload: {
    flex: 1,
    color: colors.muted,
    fontFamily: fonts.mono,
    fontSize: typography.caption,
    textAlign: 'center'
  },
  unknownChip: {
    color: colors.warn,
    fontFamily: fonts.mono,
    fontSize: typography.caption
  }
});
