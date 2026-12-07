import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, SectionList, StyleSheet, Text, TextInput, View, type ViewToken } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '@/components/ui/PressableScale';
import { NO_SEARCH_MATCH } from '@/lib/sensor_search';
import { EmptyState } from '@/components/ui/EmptyState';
import { PinToggle } from '@/components/PinToggle';
import type { ExplorerScreenProps } from '@/navigation/types';
import { loadExplorerItems } from '@/services/explorer_catalog';
import { useLivePins } from '@/hooks/useLivePins';
import {
  collapseSections,
  countSensors,
  filterSensors,
  groupSensors,
  isSensorsFilter,
  isCounterFilter,
  CHIP_FILTERS,
  COUNTER_FILTERS,
  GROUPING_LABELS,
  SENSORS_FILTER_LABELS,
  type CounterFilter,
  type SensorCounts,
  type SensorSection,
  type SensorsFilter,
  type SensorsGrouping
} from '@/lib/sensors_view';
import { useExplorerReadings } from '@/hooks/useExplorerReadings';
import { usePollingActive } from '@/hooks/usePollingActive';
import { useDrivingRestricted } from '@/store/driving_store';
import { CopilotToggle } from '@/components/CopilotToggle';
import { useDeviceStore } from '@/store/device_store';
import { runExtendedRetry } from '@/services/extended_retry_runner';
import { disposeEcuSessions } from '@/services/ecu_sessions';
import { retrySummaryText } from '@/lib/extended_retry_view';
import { humanizeError } from '@/lib/humanize_error';
import { logWarn } from '@/lib/logger';
import { errorMeta } from '@/lib/error_meta';
import {
  deriveState,
  valueText,
  ORIGIN_LABELS,
  STATE_LABELS,
  type ExplorerItem,
  type ExplorerState,
  type ReadSlot
} from '@/lib/explorer_view';
import { colors, radii, spacing, touch, typography, weights } from '@/theme/tokens';
import { UnitCardsSection } from '@/components/UnitCardsSection';
import { loadUnitIdentifications } from '@/services/unit_identification_repository';
import { LOCAL_VEHICLE_ID } from '@/config/vehicle';
import { unitCards, type UnitCard } from '@/lib/unit_card_view';

const GROUPINGS: readonly SensorsGrouping[] = ['category', 'ecu'];
const INITIAL_ROWS = 12;
const VIEWABILITY = { itemVisiblePercentThreshold: 50 };

/** Word + mark + color per state (never color alone, U6). */
const STATE_STYLE: Record<ExplorerState, { mark: string; color: string; bg: string }> = {
  valid: { mark: 'OK', color: colors.success, bg: colors.successDim },
  responding: { mark: '!', color: colors.warn, bg: colors.warnDim },
  discovered: { mark: '?', color: colors.muted, bg: colors.surface2 },
  protected: { mark: 'P', color: colors.accent, bg: colors.accentDim },
  not_compatible: { mark: 'X', color: colors.danger, bg: colors.dangerDim }
};

function StateBadge({ state, testID }: { state: ExplorerState; testID?: string }): React.JSX.Element {
  const s = STATE_STYLE[state];
  return (
    <View testID={testID} style={[styles.badge, { backgroundColor: s.bg, borderColor: s.color }]} accessibilityLabel={`Estado: ${STATE_LABELS[state]}`}>
      <Text style={[styles.badgeText, { color: s.color }]}>
        {s.mark} · {STATE_LABELS[state]}
      </Text>
    </View>
  );
}

interface RowProps {
  item: ExplorerItem;
  slot: ReadSlot;
  favorite: boolean;
  onOpen: (key: string) => void;
  onToggleFavorite: (key: string) => void;
}

const ExplorerRow = memo(function ExplorerRow({ item, slot, favorite, onOpen, onToggleFavorite }: RowProps): React.JSX.Element {
  const state = deriveState(item, slot);
  return (
    <View style={styles.row}>
      <PressableScale
        testID={`explorer-row-${item.key}`}
        accessibilityRole="button"
        accessibilityLabel={`${item.name}, ${item.label}, ${STATE_LABELS[state]}${favorite ? ', fijado en En vivo' : ''}`}
        onPress={() => onOpen(item.key)}
        style={styles.rowPress}
      >
        <View style={styles.rowMain}>
          <Text style={styles.rowName} numberOfLines={1}>
            {item.name}
          </Text>
          <Text style={styles.rowCode}>
            {item.label} · {item.ecuName} · {ORIGIN_LABELS[item.origin]}
          </Text>
          <StateBadge state={state} testID={`explorer-state-${item.key}`} />
        </View>
        <Text testID={`explorer-value-${item.key}`} style={styles.rowValue} numberOfLines={1}>
          {valueText(item, slot)}
        </Text>
      </PressableScale>
      {/* SPEC 0074: «Fijar en En vivo» (small) without opening the detail; the size is chosen in the detail. */}
      <PinToggle testID={`explorer-pin-${item.key}`} pinned={favorite} name={item.name} onToggle={() => onToggleFavorite(item.key)} />
    </View>
  );
});

const COUNTER_VALUE: Record<CounterFilter, (c: SensorCounts) => number> = {
  available: (c) => c.available,
  protected: (c) => c.protected,
  not_compatible: (c) => c.notCompatible,
  unidentified: (c) => c.unidentified
};

/** Pre-0058 testIDs of the counter values are kept. */
const COUNTER_TEST_ID: Record<CounterFilter, string> = {
  available: 'explorer-count-available',
  protected: 'explorer-count-protected',
  not_compatible: 'explorer-count-incompatible',
  unidentified: 'explorer-count-unidentified'
};

/** SPEC 0058/0073: each counter is a chip that filters what it counts (tap again to show all). */
function CounterChip({ testID, valueTestID, label, value, active, onPress }: { testID: string; valueTestID: string; label: string; value: number; active: boolean; onPress: () => void }): React.JSX.Element {
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`${value} ${label}. ${active ? 'Filtro activo: toca para ver todos' : 'Toca para filtrar'}`}
      onPress={onPress}
      style={[styles.chip, active && styles.chipActive]}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]}>
        {active ? `✓ ${label} ` : `${label} `}
        <Text testID={valueTestID} style={styles.chipCount}>
          {value}
        </Text>
      </Text>
    </PressableScale>
  );
}

function Chip({ testID, label, active, onPress }: { testID: string; label: string; active: boolean; onPress: () => void }): React.JSX.Element {
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.chip, active && styles.chipActive]}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{active ? `✓ ${label}` : label}</Text>
    </PressableScale>
  );
}

/**
 * UI step 4 — PID/DID Explorer (product). Virtualized list of everything
 * discovery found, with search, counters, filters and detail sheet.
 * It only polls visible, supported rows, via readCode (mutex), and
 * pauses when unfocused, in the background, disconnected or while driving.
 */
export function ExplorerScreen(props?: Partial<ExplorerScreenProps>): React.JSX.Element {
  const [items, setItems] = useState<ExplorerItem[] | null>(null);
  const [units, setUnits] = useState<readonly UnitCard[]>([]);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SensorsFilter>('all');
  const [viewable, setViewable] = useState<readonly string[]>([]);
  const [grouping, setGrouping] = useState<SensorsGrouping>('ecu');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const { large, small, toggleSmall: toggleFavorite } = useLivePins();
  const driving = useDrivingRestricted(); // SPEC 0060: lifted by co-pilot mode
  const connected = useDeviceStore((s) => s.connectionStatus === 'connected');
  const pollingActive = usePollingActive();
  const activeSession = useDeviceStore((s) => s.activeSession);
  const [retrying, setRetrying] = useState(false);
  const [retryMessage, setRetryMessage] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    void loadExplorerItems().then((list) => {
      if (mountedRef.current) setItems(list);
    });
    // SPEC 0061: identification cards of the units found by the last discovery.
    void loadUnitIdentifications(LOCAL_VEHICLE_ID).then((cards) => {
      if (mountedRef.current) setUnits(unitCards(cards));
    });
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // SPEC 0058: Home's counters open this view pre-filtered (also when it is already mounted).
  const routeFilter = props?.route?.params?.filter;
  useEffect(() => {
    if (isSensorsFilter(routeFilter)) setFilter(routeFilter);
  }, [routeFilter]);

  // SPEC 0057: only the Explorer reads non-engine ECUs; leaving it stops their keep-alive
  // (they reopen on demand). The engine session (stack.handler) is untouched.
  useEffect(
    () => () => {
      if (activeSession) disposeEcuSessions(activeSession);
    },
    [activeSession]
  );

  /** SPEC 0057: re-probes protected DIDs in the extended session, then reloads what was persisted. */
  const handleRetry = useCallback(async (): Promise<void> => {
    if (!activeSession || retrying) return;
    setRetrying(true);
    setRetryMessage(null);
    try {
      const results = await runExtendedRetry(activeSession);
      const list = await loadExplorerItems();
      if (!mountedRef.current) return;
      setRetryMessage(retrySummaryText(results));
      setItems(list);
    } catch (e) {
      logWarn('explorer', 'extended-session retry failed', errorMeta(e));
      if (mountedRef.current) setRetryMessage(humanizeError(e));
    } finally {
      if (mountedRef.current) setRetrying(false);
    }
  }, [activeSession, retrying]);

  const favoriteSet = useMemo(() => new Set([...large, ...small]), [large, small]);
  const all = useMemo(() => items ?? [], [items]);
  // What to poll is chosen from the discovery-based list (no slots yet); a code that turned out
  // unsupported is flagged per session and never touches the bus again (sensor_reader).
  const candidates = useMemo(
    // State filters need the live readings (a SUPPORTED code may turn out unsupported): they are
    // applied after polling, so a counter and its list always agree.
    () => filterSensors(all, {}, { query, filter: isCounterFilter(filter) ? 'all' : filter, favorites: favoriteSet }),
    [all, query, filter, favoriteSet]
  );

  const polled = useMemo(() => {
    const readable = new Set(candidates.filter((i) => i.support === 'SUPPORTED').map((i) => i.key));
    const seen = viewable.filter((k) => readable.has(k));
    return seen.length > 0 ? seen : [...readable].slice(0, INITIAL_ROWS);
  }, [candidates, viewable]);

  const slots = useExplorerReadings(polled, pollingActive && connected && !driving);
  const counts = useMemo(() => countSensors(all, slots), [all, slots]);
  // Same buckets as the counters, with the live readings (SPEC 0058).
  const visible = useMemo(() => filterSensors(candidates, slots, { query: '', filter, favorites: favoriteSet }), [candidates, slots, filter, favoriteSet]);
  // SPEC 0073 RF5: per-group collapse (ignored while searching).
  const sections = useMemo(() => collapseSections(groupSensors(visible, grouping), collapsed, query), [visible, grouping, collapsed, query]);
  const toggleSection = useCallback(
    (key: string) =>
      setCollapsed((prev) => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      }),
    []
  );

  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    // SectionList also reports section headers: keep only rows.
    setViewable(viewableItems.flatMap((v) => (v.item && typeof v.item === 'object' && 'support' in v.item ? [(v.item as ExplorerItem).key] : [])));
  }).current;

  const toggleCounter = useCallback((f: CounterFilter) => setFilter((current) => (current === f ? 'all' : f)), []);

  const navigation = props?.navigation;
  // SPEC 0073 RF6: one detail screen for every entry point.
  const openSensor = useCallback((key: string) => navigation?.navigate('Dashboard', { ref: key }), [navigation]);

  const renderItem = useCallback(
    ({ item }: { item: ExplorerItem }) => (
      <ExplorerRow item={item} slot={slots[item.key]} favorite={favoriteSet.has(item.key)} onOpen={openSensor} onToggleFavorite={toggleFavorite} />
    ),
    [slots, favoriteSet, toggleFavorite, openSensor]
  );

  const renderSectionHeader = useCallback(
    ({ section }: { section: SensorSection & { total: number; collapsed: boolean } }) => (
      <PressableScale
        testID={`explorer-section-${section.key}`}
        accessibilityRole="button"
        accessibilityState={{ expanded: !section.collapsed }}
        accessibilityLabel={`${section.title}, ${section.total}. ${section.collapsed ? 'Toca para desplegar' : 'Toca para plegar'}`}
        onPress={() => toggleSection(section.key)}
        style={styles.sectionHeader}
      >
        <Ionicons name={section.collapsed ? 'chevron-forward' : 'chevron-down'} size={20} color={colors.muted} />
        <Text style={styles.sectionTitle}>
          {section.title} · {section.total}
        </Text>
      </PressableScale>
    ),
    [toggleSection]
  );

  if (items !== null && items.length === 0) {
    return (
      <View testID="explorer-screen" style={styles.screen}>
        <EmptyState
          testID="explorer-empty"
          icon="search-outline"
          title="Aún no se han detectado datos de tu coche"
          body="Conecta el adaptador y usa «Detectar sensores de mi coche» en Ajustes. El explorador muestra solo lo que tu centralita anuncia."
          action={{ testID: 'explorer-go-settings', label: 'Ir a Ajustes', onPress: () => navigation?.navigate('Settings') }}
        />
      </View>
    );
  }

  return (
    <View testID="explorer-screen" style={styles.screen}>
      <CopilotToggle testID="explorer-copilot" />
      {driving ? (
        <Text testID="explorer-driving" style={styles.notice}>
          En marcha: las lecturas y la búsqueda se pausan. Detén el coche para usarlas.
        </Text>
      ) : (
        <TextInput
          testID="explorer-search"
          value={query}
          onChangeText={setQuery}
          placeholder="Buscar por nombre, código, unidad o centralita"
          placeholderTextColor={colors.muted}
          autoCorrect={false}
          autoCapitalize="none"
          style={styles.search}
        />
      )}
      {!connected && !driving ? (
        <Text testID="explorer-disconnected" style={styles.notice}>
          Sin conexión: se muestra lo descubierto, sin valores en vivo.
        </Text>
      ) : null}
      {/* SPEC 0073 RF3 (R4): one chip row; the counters are chips with their count. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} style={styles.filtersBar}>
        <CounterChip testID="explorer-filter-all" valueTestID="explorer-count-discovered" label={SENSORS_FILTER_LABELS.all} value={counts.total} active={filter === 'all'} onPress={() => setFilter('all')} />
        <Chip testID="explorer-filter-favorites" label={SENSORS_FILTER_LABELS.favorites} active={filter === 'favorites'} onPress={() => setFilter('favorites')} />
        {COUNTER_FILTERS.map((f) => (
          <CounterChip key={f} testID={`explorer-counter-${f}`} valueTestID={COUNTER_TEST_ID[f]} label={SENSORS_FILTER_LABELS[f]} value={COUNTER_VALUE[f](counts)} active={filter === f} onPress={() => toggleCounter(f)} />
        ))}
        {CHIP_FILTERS.filter((f) => f !== 'all' && f !== 'favorites').map((f) => (
          <Chip key={f} testID={`explorer-filter-${f}`} label={SENSORS_FILTER_LABELS[f]} active={f === filter} onPress={() => setFilter(f)} />
        ))}
        <View style={styles.chipDivider} />
        {GROUPINGS.map((g) => (
          <Chip key={g} testID={`explorer-group-${g}`} label={GROUPING_LABELS[g]} active={g === grouping} onPress={() => setGrouping(g)} />
        ))}
      </ScrollView>
      <SectionList
        testID="explorer-list"
        sections={sections}
        keyExtractor={(i) => i.key}
        renderItem={renderItem}
        renderSectionHeader={renderSectionHeader}
        stickySectionHeadersEnabled={false}
        // SectionList counts every section header and footer against this number.
        initialNumToRender={INITIAL_ROWS + 2 * sections.length}
        windowSize={5}
        removeClippedSubviews
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={VIEWABILITY}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <>
            {units.length > 0 ? <UnitCardsSection cards={units} /> : null}
            {/* SPEC 0073 RF4: the extended-session retry lives with the protected codes. */}
            {filter === 'protected' && connected && !driving && counts.protected > 0 ? (
              <PressableScale
                testID="explorer-retry-extended"
                accessibilityRole="button"
                accessibilityState={{ disabled: retrying, busy: retrying }}
                disabled={retrying}
                onPress={() => void handleRetry()}
                style={[styles.retry, retrying && styles.actionDisabled]}
              >
                <Text style={styles.actionText}>{retrying ? 'Reintentando…' : 'Reintentar en sesión extendida'}</Text>
              </PressableScale>
            ) : null}
            {filter === 'protected' && retryMessage ? (
              <Text testID="explorer-retry-result" style={styles.notice}>
                {retryMessage}
              </Text>
            ) : null}
          </>
        }
        ListEmptyComponent={
          items === null ? null : (
            <Text testID="explorer-no-results" style={styles.notice}>
              {filter === 'favorites' && favoriteSet.size === 0
                ? 'Aún no has fijado datos en En vivo. Fíjalos con el alfiler de cada dato.'
                : query.trim() !== ''
                  ? NO_SEARCH_MATCH
                  : `Ningún dato en «${SENSORS_FILTER_LABELS[filter]}».`}
            </Text>
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  chipCount: { fontWeight: '700' },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: touch.minTarget, marginTop: spacing.sm },
  chipDivider: { width: 1, alignSelf: 'stretch', backgroundColor: colors.border, marginHorizontal: spacing.xs },
  sectionTitle: { color: colors.fg, fontSize: typography.cardTitle, fontWeight: weights.cardTitle },
  rowPress: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  search: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    minHeight: touch.minTarget,
    backgroundColor: colors.surface,
    borderColor: colors.borderStrong,
    borderWidth: 1,
    borderRadius: radii.sm,
    color: colors.fg,
    fontSize: typography.body,
    paddingHorizontal: spacing.md
  },
  notice: { color: colors.muted, fontSize: typography.caption, marginHorizontal: spacing.lg, marginTop: spacing.sm },
  filtersBar: { flexGrow: 0, flexShrink: 0, marginTop: spacing.md },
  filters: { gap: spacing.sm, paddingHorizontal: spacing.lg, alignItems: 'center' },
  chip: { minHeight: touch.minTarget, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  chipActive: { borderColor: colors.accent, backgroundColor: colors.accentDim },
  chipText: { color: colors.muted, fontSize: typography.caption },
  chipTextActive: { color: colors.accent, fontWeight: '700' },
  list: { padding: spacing.lg, gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.md, padding: spacing.md, minHeight: touch.minTarget },
  rowMain: { flex: 1, gap: spacing.xs },
  rowName: { color: colors.fg, fontSize: typography.body, fontWeight: '600' },
  rowCode: { color: colors.muted, fontSize: typography.caption },
  rowValue: { color: colors.fg, fontSize: typography.bodyLarge, fontWeight: '700', maxWidth: '40%' },
  badge: { alignSelf: 'flex-start', borderWidth: 1, borderRadius: radii.pill, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  badgeText: { fontSize: typography.caption, fontWeight: '700' },
  retry: { marginHorizontal: spacing.lg, marginTop: spacing.md, minHeight: touch.minTarget, justifyContent: 'center', alignItems: 'center', borderRadius: radii.sm, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.accentDim, paddingHorizontal: spacing.md },
  actionDisabled: { opacity: 0.5 },
  actionText: { color: colors.fg, fontSize: typography.body, fontWeight: '600' }



});
