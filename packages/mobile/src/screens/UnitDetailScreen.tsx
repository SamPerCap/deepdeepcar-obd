import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Card } from '@/components/ui/Card';
import { ListRow, Group } from '@/components/ui/SettingsGroup';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { StatusRow, sectionStyles } from '@/components/HealthSection';
import { useUnitCards } from '@/components/CarUnits';
import { useHealthReportStore } from '@/store/health_report_store';
import { useDiscoveryStore } from '@/store/discovery_store';
import { loadDiscoveryReports } from '@/services/discovery_repository';
import { LOCAL_VEHICLE_ID } from '@/config/vehicle';
import { ecuName } from '@/core/constants/ecu_names';
import { unitFaults, unitSensorCount } from '@/lib/car_units_view';
import { unitDtcLabel } from '@/lib/unit_dtc_view';
import { SEVERITY_LABEL } from '@/lib/health_view';
import { severityBadge } from '@/lib/status_badge';
import type { UnitDetailScreenProps } from '@/navigation/types';
import { colors, spacing, typography } from '@/theme/tokens';
import { dtcDetailText } from '@/lib/dtc_detail';

/**
 * SPEC 0075 RF5 — one control unit (stacked from Coche → Centralitas): what it said about
 * itself, its faults in the last read and a link to its sensors in Datos → Sensores. Reads
 * nothing from the car (no polling, no bus).
 */
export function UnitDetailScreen({ navigation, route }: Partial<UnitDetailScreenProps>): React.JSX.Element {
  const address = route?.params?.address ?? '';
  const name = ecuName(address);
  const cards = useUnitCards();
  const card = cards?.find((c) => c.address.toUpperCase() === address.toUpperCase()) ?? null;
  const dtc = useHealthReportStore((s) => s.dtc);
  const faults = unitFaults(address, dtc);
  const revision = useDiscoveryStore((s) => s.revision);
  const [sensors, setSensors] = useState<number | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    void loadDiscoveryReports(LOCAL_VEHICLE_ID).then((reports) => {
      if (mounted.current) setSensors(unitSensorCount(address, reports));
    });
    return () => {
      mounted.current = false;
    };
  }, [address, revision]);

  return (
    <ScrollView testID="unit-detail" style={styles.screen} contentContainerStyle={styles.content}>
      <Text testID="unit-detail-title" style={styles.title}>
        {name} <Text style={styles.address}>({address})</Text>
      </Text>
      <SectionHeader first icon="information-circle-outline" title="Identificación" subtitle="Lo que la centralita dice de sí misma" />
      <Card testID="unit-detail-identification" style={styles.card}>
        {card?.fields.map((f) => (
          <View key={f.label} style={styles.field}>
            <Text style={styles.label}>{f.label}</Text>
            <Text testID={`unit-detail-field-${f.label}`} style={styles.value}>
              {f.value}
            </Text>
          </View>
        ))}
        {card?.empty ? <Text style={styles.label}>{card.empty}</Text> : null}
        {cards && !card ? <Text style={styles.label}>Sin identificación guardada: detecta los sensores de nuevo.</Text> : null}
      </Card>
      <SectionHeader icon="warning-outline" title="Averías" subtitle="Según la última lectura" />
      <Card testID="unit-detail-faults" style={styles.card}>
        {faults.state === 'unread' ? (
          <Text testID="unit-detail-faults-unread" style={sectionStyles.body}>
            Aún no se han leído sus averías.
          </Text>
        ) : null}
        {faults.state === 'ok' || faults.state === 'note' ? (
          <Text testID="unit-detail-faults-note" style={sectionStyles.body}>
            {faults.group?.note}
          </Text>
        ) : null}
        {faults.group?.dtcs.map((d) => (
          <StatusRow
            key={`${d.ecu ?? ''}:${d.udsCode ?? d.code}`}
            testID={`unit-detail-dtc-${d.code}`}
            label={unitDtcLabel(d)}
            detail={`${dtcDetailText(d)} ${SEVERITY_LABEL[d.severity]}.`}
            badge={severityBadge(d.severity)}
          />
        ))}
      </Card>
      <Group>
        <ListRow
          testID="unit-detail-read-faults"
          icon="warning-outline"
          title={faults.state === 'unread' ? 'Leer averías' : 'Ver todas las averías'}
          subtitle="Coche → Averías"
          onPress={() => navigation?.navigate('Health', { segment: 'faults' })}
        />
        <ListRow
          testID="unit-detail-sensors"
          icon="speedometer-outline"
          title={sensors === null ? 'Sensores de esta centralita' : `Sensores de esta centralita: ${sensors}`}
          subtitle="Datos → Sensores"
          onPress={() => navigation?.navigate('Explorer', { segment: 'sensors', query: name })}
        />
        <ListRow
          testID="unit-detail-sweep"
          icon="construct-outline"
          title="Exploración de DIDs"
          subtitle="Coche → Centralitas → Avanzado"
          onPress={() => navigation?.navigate('Health', { segment: 'units', advanced: true })}
        />
      </Group>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.sm },
  title: { color: colors.fg, fontSize: typography.cardTitle },
  address: { color: colors.muted, fontSize: typography.caption },
  card: { gap: spacing.sm },
  field: { gap: 2 },
  label: { color: colors.muted, fontSize: typography.caption },
  value: { color: colors.fg, fontSize: typography.body }
});
