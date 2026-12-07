import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { loadExplorerItems } from '@/services/explorer_catalog';
import { catalogIndex } from '@/infrastructure/sensor_catalog_loader';
import { usePinnedWidgets } from '@/hooks/usePinnedWidgets';
import { usePedalTravel } from '@/hooks/usePedalTravel';
import { normalRangeText } from '@/lib/sensor_meaning';
import { pinButtonState } from '@/lib/sensor_display_catalog';
import { fuelCompanion, fuelCrossCheckText, ENGINE_FUEL_REF } from '@/lib/fuel_crosscheck';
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
import { colors, radii, spacing, touch, typography } from '@/theme/tokens';

/** Decoded value of a slot, null when there is none (failed, raw bytes or not read yet). */
export function slotValue(slot: ReadSlot | undefined): number | null {
  return slot?.ok && slot.dto.rawHex === undefined ? slot.dto.value : null;
}

/** Pin button label and whether it is disabled (same rules as the pre-0073 detail sheet). */
export function pinAction(canPin: boolean, state: ReturnType<typeof pinButtonState>): { label: string; disabled: boolean } {
  if (!canPin) return { label: 'Sin fórmula: no se puede añadir', disabled: true };
  if (state === 'pinned') return { label: 'Quitar de telemetría', disabled: false };
  if (state === 'limit') return { label: 'Telemetría llena (máx. 3)', disabled: true };
  return { label: 'Añadir a telemetría', disabled: false };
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
  const { pinned, toggle } = usePinnedWidgets();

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
  const state = item ? deriveState(item, slot) : undefined;
  const reason = item ? supportExplanation(item) : null;
  // SPEC 0059 RF3: «Pisado: N %» under the pedal value (PID 49 / 4A).
  const pedalText = usePedalTravel(sensorRef, slotValue(slot));
  const engineIsThis = sensorRef === ENGINE_FUEL_REF;
  const fuelText = fuelCompanion(sensorRef)
    ? fuelCrossCheckText(slotValue(engineIsThis ? slot : companionSlot), slotValue(engineIsThis ? companionSlot : slot))
    : null;
  const canPin = definition !== undefined && (item === undefined || item.support === 'SUPPORTED');
  const pin = pinAction(canPin, pinButtonState(sensorRef, pinned));

  return (
    <View testID="sensor-detail-info" style={styles.wrap}>
      {item?.description ? <Text style={styles.desc}>{item.description}</Text> : null}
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
      <PressableScale
        testID="detail-pin"
        accessibilityRole="button"
        accessibilityState={{ disabled: pin.disabled }}
        disabled={pin.disabled}
        onPress={() => toggle(sensorRef)}
        style={[styles.action, !pin.disabled && styles.actionPrimary, pin.disabled && styles.actionDisabled]}
      >
        <Text style={styles.actionText}>{pin.label}</Text>
      </PressableScale>
      <SectionHeader icon="code-slash-outline" title="Detalle técnico" />
      <View style={styles.fields}>
        <Field label="Código" value={item ? `${item.label}${definition?.odxId ? ` (${definition.odxId})` : ''}` : sensorRef} />
        {item ? <Field label="Centralita de origen" value={`${item.ecuName} (${item.ecuAddress})`} /> : null}
        {item ? <Field label="Catálogo" value={ORIGIN_LABELS[item.origin]} /> : null}
        <Field label="Fórmula" value={formulaText(definition)} testID="detail-formula" />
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
  action: { minHeight: touch.minTarget, justifyContent: 'center', alignItems: 'center', borderRadius: radii.sm, borderWidth: 1, borderColor: colors.borderStrong, paddingHorizontal: spacing.md },
  actionPrimary: { borderColor: colors.accent, backgroundColor: colors.accentDim },
  actionDisabled: { opacity: 0.5 },
  actionText: { color: colors.fg, fontSize: typography.body, fontWeight: '600' },
});
