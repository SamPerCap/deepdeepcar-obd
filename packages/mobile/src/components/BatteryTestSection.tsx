import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { HealthSection, StatusRow, sectionStyles } from '@/components/HealthSection';
import { FadeIn } from '@/components/ui/FadeIn';
import { PressableScale } from '@/components/ui/PressableScale';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { BATTERY_STEP_TEXT, BATTERY_TEST_DISCLAIMER, type BatteryType } from '@/application/services/battery_test_service';
import { useBatteryTest } from '@/hooks/useBatteryTest';
import { trafficBadge } from '@/lib/status_badge';
import { colors, fonts, radii, spacing, typography } from '@/theme/tokens';

const TYPES: ReadonlyArray<{ key: BatteryType; label: string }> = [
  { key: 'unknown', label: 'No lo sé' },
  { key: 'flooded', label: 'Normal' },
  { key: 'efb', label: 'EFB' },
  { key: 'agm', label: 'AGM' }
];
const PARKED: ReadonlyArray<{ key: 'recent' | 'rested'; label: string }> = [
  { key: 'recent', label: 'Menos de 2 h' },
  { key: 'rested', label: 'Más de 2 h' }
];

/** SPEC 0087 B — guided battery and cranking test (Coche → Salud); the sequence lives in `useBatteryTest`. */
export function BatteryTestSection({ connected, blocked }: { connected: boolean; blocked: boolean }): React.JSX.Element {
  const [batteryType, setBatteryType] = useState<BatteryType>('unknown');
  const [parked, setParked] = useState<'recent' | 'rested'>('recent');
  const { step, result, notice, error, start, cancel } = useBatteryTest(connected, blocked);
  const text = step ? BATTERY_STEP_TEXT[step.phase] : null;
  const crank = step?.phase === 'crank';
  return (
    <HealthSection
      testID="health-battery"
      title="Prueba de batería y arranque"
      summary="Reposo, arranque y carga, en 2 minutos"
      actionLabel="Empezar"
      onAction={() => start({ batteryType, rested: parked === 'rested' })}
      busy={step !== null}
      disabled={!connected || blocked}
      disclaimer={BATTERY_TEST_DISCLAIMER}
    >
      {step && text ? (
        <View testID="health-battery-step" style={[styles.step, crank && styles.stepCrank]} accessibilityLiveRegion="assertive">
          <Text testID="health-battery-step-title" style={[styles.stepTitle, crank && styles.stepTitleCrank]}>
            {text.title}
          </Text>
          <Text style={styles.stepInstruction}>{text.instruction}</Text>
          {step.progress !== null ? (
            <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(step.progress * 100) }}>
              <View style={[styles.fill, { width: `${Math.round(step.progress * 100)}%` }]} />
            </View>
          ) : null}
          <PressableScale testID="health-battery-cancel" accessibilityRole="button" onPress={cancel} style={sectionStyles.secondaryButton}>
            <Text style={sectionStyles.secondaryButtonLabel}>Cancelar</Text>
          </PressableScale>
        </View>
      ) : (
        <View style={styles.choices}>
          <Text style={sectionStyles.muted}>Tipo de batería (con start-stop suele ser EFB o AGM; lo pone en la etiqueta)</Text>
          <View style={styles.control}>
            <SegmentedControl testID="health-battery-type" segments={TYPES} value={batteryType} onChange={setBatteryType} />
          </View>
          <Text style={sectionStyles.muted}>¿Cuánto lleva parado el motor?</Text>
          <View style={styles.control}>
            <SegmentedControl testID="health-battery-parked" segments={PARKED} value={parked} onChange={setParked} />
          </View>
        </View>
      )}
      {notice ? (
        <Text testID="health-battery-notice" style={sectionStyles.body}>
          {notice}
        </Text>
      ) : null}
      {error ? <Text style={sectionStyles.error}>{error}</Text> : null}
      {result ? (
        <FadeIn>
          {result.checks.map((c) => (
            <StatusRow key={c.id} testID={`health-battery-${c.id}`} label={c.label} detail={c.message} badge={trafficBadge(c.traffic)} />
          ))}
        </FadeIn>
      ) : null}
    </HealthSection>
  );
}

const styles = StyleSheet.create({
  choices: { marginTop: spacing.sm, gap: spacing.xs },
  // The segmented control brings the side margin of a full-width tab; inside a card it is cancelled.
  control: { marginHorizontal: -spacing.lg },
  step: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radii.md, padding: spacing.lg, marginTop: spacing.md },
  stepCrank: { borderColor: colors.accent, backgroundColor: colors.accentDim },
  stepTitle: { color: colors.fg, fontFamily: fonts.display, fontSize: typography.title },
  stepTitleCrank: { color: colors.accent, fontSize: typography.valueCompact },
  stepInstruction: { color: colors.fg, fontFamily: fonts.body, fontSize: typography.bodyLarge, marginTop: spacing.sm },
  track: { height: spacing.sm, borderRadius: radii.pill, backgroundColor: colors.surface2, marginTop: spacing.md, overflow: 'hidden' },
  fill: { height: spacing.sm, backgroundColor: colors.accent }
});
