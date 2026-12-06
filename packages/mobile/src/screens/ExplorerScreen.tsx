import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, ScrollView, SectionList, StyleSheet, Text, TextInput, View, type ViewToken } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { SensorValueView } from '@/components/SensorValueView';
import { NO_SEARCH_MATCH } from '@/lib/sensor_search';
import { EmptyState } from '@/components/ui/EmptyState';
import { FavoriteStar } from '@/components/FavoriteStar';
import type { ExplorerScreenProps } from '@/navigation/types';
import { loadExplorerItems } from '@/services/explorer_catalog';
import { useFavorites } from '@/hooks/useFavorites';
import {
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
import { usePinnedWidgets } from '@/hooks/usePinnedWidgets';
import { useExplorerReadings } from '@/hooks/useExplorerReadings';
import { usePollingActive } from '@/hooks/usePollingActive';
import { useDrivingRestricted } from '@/store/driving_store';
import { CopilotToggle } from '@/components/CopilotToggle';
import { useDeviceStore } from '@/store/device_store';
import { pinButtonState } from '@/lib/sensor_display_catalog';
import { normalRangeText } from '@/lib/sensor_meaning';
import { runExtendedRetry } from '@/services/extended_retry_runner';
import { disposeEcuSessions } from '@/services/ecu_sessions';
import { retrySummaryText } from '@/lib/extended_retry_view';
import { humanizeError } from '@/lib/humanize_error';
import { logWarn } from '@/lib/logger';
import { errorMeta } from '@/lib/error_meta';
import {
  deriveState,
  formulaText,
  updateRateText,
  valueText,
  ORIGIN_LABELS,
  STATE_HELP,
  STATE_LABELS,
  supportExplanation,
  type ExplorerItem,
  type ExplorerState,
  type ReadSlot
} from '@/lib/explorer_view';
import { colors, radii, spacing, touch, typography, weights, fonts } from '@/theme/tokens';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { usePedalTravel } from '@/hooks/usePedalTravel';
import { UnitCardsSection } from '@/components/UnitCardsSection';
import { loadUnitIdentifications } from '@/services/unit_identification_repository';
import { LOCAL_VEHICLE_ID } from '@/config/vehicle';
import { unitCards, type UnitCard } from '@/lib/unit_card_view';
import { fuelCompanion, fuelCrossCheckText, ENGINE_FUEL_REF } from '@/lib/fuel_crosscheck';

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
        accessibilityLabel={`${item.name}, ${item.label}, ${STATE_LABELS[state]}${favorite ? ', favorito' : ''}`}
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
      {/* SPEC 0058: star without opening the detail. */}
      <FavoriteStar testID={`explorer-star-${item.key}`} favorite={favorite} name={item.name} onToggle={() => onToggleFavorite(item.key)} />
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

/** SPEC 0058: each counter is also the filter for what it counts (tap again to show all). */
function Counter({ filter, value, active, onPress }: { filter: CounterFilter; value: number; active: boolean; onPress: () => void }): React.JSX.Element {
  const label = SENSORS_FILTER_LABELS[filter];
  return (
    <PressableScale
      testID={`explorer-counter-${filter}`}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`${value} ${label}. ${active ? 'Filtro activo: toca para ver todos' : 'Toca para filtrar'}`}
      onPress={onPress}
      style={[styles.counter, active && styles.counterActive]}
    >
      <Text testID={COUNTER_TEST_ID[filter]} style={[styles.counterValue, active && styles.counterValueActive]}>
        {value}
      </Text>
      <Text style={styles.counterLabel} numberOfLines={2}>
        {active ? `✓ ${label}` : label}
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

function Field({ label, value, testID }: { label: string; value: string; testID?: string }): React.JSX.Element {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text testID={testID} style={styles.fieldValue}>
        {value}
      </Text>
    </View>
  );
}

interface DetailProps {
  item: ExplorerItem;
  slot: ReadSlot;
  /** SPEC 0062 RF6: reading of the other fuel source (14B4 / 2206@714), when this item is one of them. */
  companionSlot?: ReadSlot;
  favorite: boolean;
  pinned: readonly string[];
  onTogglePin: (key: string) => void;
  onToggleFavorite: (key: string) => void;
  onClose: () => void;
}

/** Decoded value of a slot, null when there is none (failed, raw bytes or not read yet). */
function slotValue(slot: ReadSlot | undefined): number | null {
  return slot?.ok && slot.dto.rawHex === undefined ? slot.dto.value : null;
}

function ExplorerDetail({ item, slot, companionSlot, favorite, pinned, onTogglePin, onToggleFavorite, onClose }: DetailProps): React.JSX.Element {
  const state = deriveState(item, slot);
  const reason = supportExplanation(item);
  const normal = item.definition ? normalRangeText(item.definition) : undefined;
  const pinState = pinButtonState(item.key, pinned);
  const canPin = item.definition !== undefined && item.support === 'SUPPORTED';
  const pinLabel = !canPin
    ? 'Sin fórmula: no se puede añadir'
    : pinState === 'pinned'
      ? 'Quitar de telemetría'
      : pinState === 'limit'
        ? 'Telemetría llena (máx. 3)'
        : 'Añadir a telemetría';
  const pinDisabled = !canPin || pinState === 'limit';
  // SPEC 0059 RF3: «Pisado: N %» under the pedal value (PID 49 / 4A).
  const pedalText = usePedalTravel(item.key, slotValue(slot));
  const engineIsThis = item.key === ENGINE_FUEL_REF;
  const fuelText = fuelCompanion(item.key)
    ? fuelCrossCheckText(slotValue(engineIsThis ? slot : companionSlot), slotValue(engineIsThis ? companionSlot : slot))
    : null;
  return (
    <Modal testID="explorer-detail" visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <ScrollView contentContainerStyle={styles.sheetBody}>
            <Text accessibilityRole="header" style={styles.sheetTitle}>{item.name}</Text>
            <Text style={styles.sheetDesc}>{item.description}</Text>
            {normal !== undefined ? (
              <View style={styles.field} testID="explorer-detail-normal">
                <Text style={styles.fieldLabel}>Valor normal</Text>
                <Text style={styles.fieldValue}>{normal}</Text>
              </View>
            ) : null}
            {/* UI step 7: one main value, large; the state beside it and the technical details grouped below. */}
            <View style={styles.hero}>
              <Text style={styles.fieldLabel}>Valor actual</Text>
              <Text testID="explorer-detail-value" style={styles.heroValue}>
                {valueText(item, slot)}
              </Text>
              {pedalText !== null ? (
                <Text testID="explorer-detail-pedal" style={styles.sheetHelp}>
                  {pedalText}
                </Text>
              ) : null}
              {fuelText !== null ? (
                <Text testID="explorer-detail-fuel" style={styles.sheetHelp}>
                  {fuelText}
                </Text>
              ) : null}
              {item.definition?.vizKind === 'bits' && slotValue(slot) !== null ? (
                <SensorValueView testID="explorer-detail" spec={item.definition} value={slotValue(slot)} />
              ) : null}
              <StateBadge state={state} testID="explorer-detail-state" />
              <Text style={styles.sheetHelp}>{STATE_HELP[state]}</Text>
              {reason ? (
                <Text testID="explorer-detail-reason" style={styles.sheetHelp}>
                  {reason}
                </Text>
              ) : null}
            </View>
            <SectionHeader icon="code-slash-outline" title="Detalle técnico" />
            <View style={styles.fields}>
            <Field label="Código" value={`${item.label}${item.definition?.odxId ? ` (${item.definition.odxId})` : ''}`} />
            <Field label="Centralita de origen" value={`${item.ecuName} (${item.ecuAddress})`} />
            <Field label="Catálogo" value={ORIGIN_LABELS[item.origin]} />
            <Field label="Fórmula" value={formulaText(item.definition)} testID="explorer-detail-formula" />
            <Field label="Unidad" value={item.definition?.unit || '—'} />
            <Field label="Frecuencia de actualización" value={updateRateText(slot)} testID="explorer-detail-rate" />
            </View>
            <View style={styles.sheetActions}>
              <PressableScale
                testID="explorer-detail-pin"
                accessibilityRole="button"
                accessibilityState={{ disabled: pinDisabled }}
                disabled={pinDisabled}
                onPress={() => onTogglePin(item.key)}
                style={[styles.action, styles.actionPrimary, pinDisabled && styles.actionDisabled]}
              >
                <Text style={styles.actionText}>{pinLabel}</Text>
              </PressableScale>
              <PressableScale
                testID="explorer-detail-favorite"
                accessibilityRole="button"
                onPress={() => onToggleFavorite(item.key)}
                style={styles.action}
              >
                <Text style={styles.actionText}>{favorite ? '★ Quitar de favoritos' : '☆ Marcar favorito'}</Text>
              </PressableScale>
              <PressableScale testID="explorer-detail-close" accessibilityRole="button" onPress={onClose} style={styles.action}>
                <Text style={styles.actionText}>Cerrar</Text>
              </PressableScale>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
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
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [viewable, setViewable] = useState<readonly string[]>([]);
  const [grouping, setGrouping] = useState<SensorsGrouping>('category');
  const { favorites, toggle: toggleFavorite } = useFavorites();
  const { pinned, toggle: togglePin } = usePinnedWidgets();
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

  const favoriteSet = useMemo(() => new Set(favorites), [favorites]);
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
    const base = seen.length > 0 ? seen : [...readable].slice(0, INITIAL_ROWS);
    const withOpen = openKey && readable.has(openKey) && !base.includes(openKey) ? [openKey, ...base] : base;
    // SPEC 0062 RF6: the fuel detail card compares engine and cluster litres, so both are read.
    // Checked against every item, not the filtered list: a search must not hide the comparison.
    const companion = openKey ? fuelCompanion(openKey) : null;
    const companionReadable = companion !== null && all.some((i) => i.key === companion && i.support === 'SUPPORTED');
    return companion && companionReadable && !withOpen.includes(companion) ? [...withOpen, companion] : withOpen;
  }, [all, candidates, viewable, openKey]);

  const slots = useExplorerReadings(polled, pollingActive && connected && !driving);
  const counts = useMemo(() => countSensors(all, slots), [all, slots]);
  // Same buckets as the counters, with the live readings (SPEC 0058).
  const visible = useMemo(() => filterSensors(candidates, slots, { query: '', filter, favorites: favoriteSet }), [candidates, slots, filter, favoriteSet]);
  const sections = useMemo(() => groupSensors(visible, grouping), [visible, grouping]);

  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    // SectionList also reports section headers: keep only rows.
    setViewable(viewableItems.flatMap((v) => (v.item && typeof v.item === 'object' && 'support' in v.item ? [(v.item as ExplorerItem).key] : [])));
  }).current;

  const toggleCounter = useCallback((f: CounterFilter) => setFilter((current) => (current === f ? 'all' : f)), []);

  const renderItem = useCallback(
    ({ item }: { item: ExplorerItem }) => (
      <ExplorerRow item={item} slot={slots[item.key]} favorite={favoriteSet.has(item.key)} onOpen={setOpenKey} onToggleFavorite={toggleFavorite} />
    ),
    [slots, favoriteSet, toggleFavorite]
  );

  const renderSectionHeader = useCallback(
    ({ section }: { section: SensorSection }) => (
      <Text testID={`explorer-section-${section.key}`} accessibilityRole="header" style={styles.sectionTitle}>
        {section.title} · {section.data.length}
      </Text>
    ),
    []
  );

  const openItem = openKey ? all.find((i) => i.key === openKey) : undefined;
  const openCompanion = openKey ? fuelCompanion(openKey) : null;
  const navigation = props?.navigation;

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
      <Text testID="explorer-count-discovered" style={styles.total}>
        {counts.total} datos descubiertos en tu coche
      </Text>
      <View style={styles.counters}>
        {COUNTER_FILTERS.map((f) => (
          <Counter key={f} filter={f} value={COUNTER_VALUE[f](counts)} active={filter === f} onPress={() => toggleCounter(f)} />
        ))}
      </View>
      <CopilotToggle testID="explorer-copilot" />
      {connected && !driving && counts.protected > 0 ? (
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
      {retryMessage ? (
        <Text testID="explorer-retry-result" style={styles.notice}>
          {retryMessage}
        </Text>
      ) : null}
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
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} style={styles.filtersBar}>
        {CHIP_FILTERS.map((f) => (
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
        ListHeaderComponent={units.length > 0 ? <UnitCardsSection cards={units} /> : null}
        ListEmptyComponent={
          items === null ? null : (
            <Text testID="explorer-no-results" style={styles.notice}>
              {filter === 'favorites' && favorites.length === 0
                ? 'Aún no tienes favoritos. Márcalos con la estrella de cada dato.'
                : query.trim() !== ''
                  ? NO_SEARCH_MATCH
                  : `Ningún dato en «${SENSORS_FILTER_LABELS[filter]}».`}
            </Text>
          )
        }
      />
      {openItem ? (
        <ExplorerDetail
          item={openItem}
          slot={slots[openItem.key]}
          companionSlot={openCompanion ? slots[openCompanion] : undefined}
          favorite={favoriteSet.has(openItem.key)}
          pinned={pinned}
          onTogglePin={togglePin}
          onToggleFavorite={toggleFavorite}
          onClose={() => setOpenKey(null)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  counters: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  total: { color: colors.muted, fontSize: typography.caption, marginHorizontal: spacing.lg, marginTop: spacing.md },
  counter: { flex: 1, minHeight: touch.minTarget, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.sm, padding: spacing.sm, alignItems: 'center' },
  counterActive: { borderColor: colors.accent, backgroundColor: colors.accentDim },
  counterValue: { color: colors.fg, fontSize: typography.title, fontWeight: '700' },
  counterValueActive: { color: colors.accent },
  counterLabel: { color: colors.muted, fontSize: typography.caption, textAlign: 'center' },
  chipDivider: { width: 1, alignSelf: 'stretch', backgroundColor: colors.border, marginHorizontal: spacing.xs },
  sectionTitle: { color: colors.fg, fontSize: typography.cardTitle, fontWeight: weights.cardTitle, marginTop: spacing.md },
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
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: { maxHeight: '90%', backgroundColor: colors.surface, borderTopLeftRadius: radii.md, borderTopRightRadius: radii.md, borderColor: colors.borderStrong, borderWidth: 1 },
  sheetBody: { padding: spacing.xl, gap: spacing.lg },
  sheetTitle: { color: colors.fg, fontSize: typography.sectionTitle, fontWeight: weights.sectionTitle },
  hero: { backgroundColor: colors.surface2, borderRadius: radii.md, padding: spacing.xl, gap: spacing.sm },
  heroValue: { color: colors.fg, fontFamily: fonts.mono, fontSize: typography.value },
  fields: { gap: spacing.md },
  sheetDesc: { color: colors.fg, fontSize: typography.body },
  sheetHelp: { color: colors.muted, fontSize: typography.caption },
  field: { gap: 2 },
  fieldLabel: { color: colors.muted, fontSize: typography.caption },
  fieldValue: { color: colors.fg, fontSize: typography.body },
  sheetActions: { gap: spacing.sm, marginTop: spacing.sm },
  action: { minHeight: touch.minTarget, justifyContent: 'center', alignItems: 'center', borderRadius: radii.sm, borderWidth: 1, borderColor: colors.borderStrong, paddingHorizontal: spacing.md },
  retry: { marginHorizontal: spacing.lg, marginTop: spacing.md, minHeight: touch.minTarget, justifyContent: 'center', alignItems: 'center', borderRadius: radii.sm, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.accentDim, paddingHorizontal: spacing.md },
  actionPrimary: { borderColor: colors.accent, backgroundColor: colors.accentDim },
  actionDisabled: { opacity: 0.5 },
  actionText: { color: colors.fg, fontSize: typography.body, fontWeight: '600' }



});
