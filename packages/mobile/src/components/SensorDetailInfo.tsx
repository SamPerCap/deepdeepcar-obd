import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { loadExplorerItems } from '@/services/explorer_catalog';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import { LivePinControl } from '@/components/LivePinControl';
import { usePedalTravel } from '@/hooks/usePedalTravel';
import { normalRangeText } from '@/lib/sensor_meaning';
import { parseSensorKey } from '@/core/value_objects/sensor_definition';
import { fuelCompanion, fuelCrossCheckText, fuelLitresText, ENGINE_FUEL_REF, FUEL_PERCENT_REF } from '@/lib/fuel_crosscheck';
import { correctionFor } from '@/infrastructure/sensor_corrections';
import { correctionFormulaText } from '@/core/value_objects/sensor_correction';
import {
  deriveState,
  formulaText,
  updateRateText,
  ORIGIN_LABELS,
  STATE_HELP,
  STATE_LABELS,
  supportExplanation,
  type ExplorerItem,
  type ReadSlot,
} from '@/lib/explorer_view';
import { candidateValueText, probableOf } from '@/lib/vag_candidate_view';
import { colors, radii, spacing, typography } from '@/theme/tokens';

/** Decoded value of a slot, null when there is none (failed, raw bytes or not read yet). */
export function slotValue(slot: ReadSlot | undefined): number | null {
  return slot?.ok && slot.dto.rawHex === undefined ? slot.dto.value : null;
}

/** Spanish decimal comma, `decimals` places. */
function formatNumber(value: number, decimals: number): string {
  return value.toFixed(decimals).replace('.', ',');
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

export interface SensorDetailInfoProps {
  sensorRef: string;
  slot: ReadSlot;
  /** SPEC 0062 RF6: reading of the other fuel source when this ref is one of them. */
  companionSlot?: ReadSlot;
}

/**
 * SPEC 0073 — what the old Sensores detail sheet showed, now under the one detail screen:
 * meaning, normal value, state and why, pedal travel, fuel cross-check, pin and technical fields.
 * The discovery item gives the state and origin; without discovery the catalog entry is used.
 */
export function SensorDetailInfo({ sensorRef, slot, companionSlot }: SensorDetailInfoProps): React.JSX.Element {
  const [item, setItem] = useState<ExplorerItem | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    void loadExplorerItems().then((list) => {
      if (alive) setItem(list.find((i) => i.key === sensorRef));
    });
    return () => {
      alive = false;
    };
  }, [sensorRef]);

  const definition = item?.definition ?? catalogIndex().get(sensorRef);
  const normal = definition ? normalRangeText(definition) : undefined;
  // SPEC 0085: a formula nobody confirmed here is shown only on this screen, always labelled.
  const probable = probableOf(item?.candidate);
  const state = item ? deriveState(item, slot) : undefined;
  const reason = item ? supportExplanation(item) : null;
  // SPEC 0059 RF3: «Pisado: N %» under the pedal value (PID 49 / 4A).
  const pedalText = usePedalTravel(sensorRef, slotValue(slot));
  const engineIsThis = sensorRef === ENGINE_FUEL_REF;
  // SPEC 0079: the percent PID shows the engine litres; the litres pair keeps the 0062 cross-check.
  const fuelText =
    sensorRef === FUEL_PERCENT_REF
      ? fuelLitresText(slotValue(companionSlot))
      : fuelCompanion(sensorRef)
        ? fuelCrossCheckText(slotValue(engineIsThis ? slot : companionSlot), slotValue(engineIsThis ? companionSlot : slot))
        : null;
  // SPEC 0079 RF5: a per-vehicle correction is always visible, with the value the car really sent.
  const correction = correctionFor(sensorRef);
  const originalValue = slot?.ok ? slot.dto.originalValue : undefined;
  const originalText =
    originalValue !== undefined ? `Valor original del coche: ${formatNumber(originalValue, definition?.decimals ?? 1)}${slot?.ok && slot.dto.unit ? ` ${slot.dto.unit}` : ''}` : null;
  // SPEC 0074: large needs a formula and a supported code; small only a canonical key.
  const canPinLarge = definition !== undefined && (item === undefined || item.support === 'SUPPORTED');
  const canPinSmall = parseSensorKey(sensorRef) !== null;

  return (
    <View testID="sensor-detail-info" style={styles.wrap}>
      {item?.description ? <Text style={styles.desc}>{item.description}</Text> : null}
      {probable ? (
        <Field
          testID="detail-candidate"
          label="Interpretación sin confirmar"
          value={`${probable.name}: ${candidateValueText(probable, slot?.ok ? slot.dto.rawHex : undefined)}`}
        />
      ) : null}
      {normal !== undefined ? <Field testID="detail-normal" label="Valor normal" value={normal} /> : null}
      {pedalText !== null ? (
        <Text testID="detail-pedal" style={styles.help}>
          {pedalText}
        </Text>
      ) : null}
      {fuelText !== null ? (
        <Text testID="detail-fuel" style={styles.help}>
          {fuelText}
        </Text>
      ) : null}
      {correction ? (
        <View testID="detail-correction">
          <Field label="Corrección" value={`${correctionFormulaText(correction)} — ${correction.reason}`} />
          {originalText !== null ? (
            <Text testID="detail-original" style={styles.help}>
              {originalText}
            </Text>
          ) : null}
        </View>
      ) : null}
      {state ? (
        <View testID="detail-state" style={styles.state}>
          <Text style={styles.stateWord}>Estado: {STATE_LABELS[state]}</Text>
          <Text style={styles.help}>{STATE_HELP[state]}</Text>
          {reason ? (
            <Text testID="detail-reason" style={styles.help}>
              {reason}
            </Text>
          ) : null}
        </View>
      ) : null}
      <LivePinControl sensorRef={sensorRef} canPinSmall={canPinSmall} canPinLarge={canPinLarge} />
      <SectionHeader icon="code-slash-outline" title="Detalle técnico" />
      <View style={styles.fields}>
        <Field label="Código" value={item ? `${item.label}${definition?.odxId ? ` (${definition.odxId})` : ''}` : sensorRef} />
        {item ? <Field label="Centralita de origen" value={`${item.ecuName} (${item.ecuAddress})`} /> : null}
        {item ? <Field label="Catálogo" value={ORIGIN_LABELS[item.origin]} /> : null}
        <Field label="Fórmula" value={probable ? `${formulaText(probable)} (sin confirmar)` : formulaText(definition)} testID="detail-formula" />
        <Field label="Unidad" value={definition?.unit || '—'} />
        <Field label="Frecuencia de actualización" value={updateRateText(slot)} testID="detail-rate" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', gap: spacing.md, marginTop: spacing.lg },
  desc: { color: colors.fg, fontSize: typography.body },
  help: { color: colors.muted, fontSize: typography.caption },
  state: { backgroundColor: colors.surface2, borderRadius: radii.md, padding: spacing.md, gap: spacing.xs },
  stateWord: { color: colors.fg, fontSize: typography.body, fontWeight: '700' },
  fields: { gap: spacing.md },
  field: { gap: 2 },
  fieldLabel: { color: colors.muted, fontSize: typography.caption },
  fieldValue: { color: colors.fg, fontSize: typography.body },
});
