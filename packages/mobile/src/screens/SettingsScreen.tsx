import React from 'react';
import { View, ScrollView, StyleSheet } from 'react-native';
import { RecordingSettingsSection } from '@/components/RecordingSettingsSection';
import { VoltageProfileSection } from '@/components/VoltageProfileSection';
import { CopilotToggle } from '@/components/CopilotToggle';
import { SectionHeader } from '@/components/ui/SectionHeader';
import { Collapsible, Group, ListRow } from '@/components/ui/SettingsGroup';
import type { SettingsScreenProps } from '@/navigation/types';
import { colors, spacing } from '@/theme/tokens';

/**
 * «Ajustes» (SPEC 0077, R2: at most 4 groups): Conexión (adapter + co-pilot), Coche (charging
 * system profile), Grabación y demo, and a folded Desarrollador (logs, BLE probe, engine code
 * list). Car actions live in Coche: discovery and the DID sweep in Centralitas (SPEC 0075/0077).
 */
export function SettingsScreen(props?: Partial<SettingsScreenProps>): React.JSX.Element {
  const navigation = props?.navigation;
  return (
    <View testID="settings-screen" style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <SectionHeader testID="settings-group-connection" first icon="bluetooth-outline" title="Conexión" subtitle="El adaptador y el modo copiloto" />
        <Group>
          <ListRow testID="settings-open-devices" icon="hardware-chip-outline" title="Dispositivos" subtitle="Emparejar y conectar el adaptador" onPress={() => navigation?.navigate('Devices')} />
          <View style={styles.inset}>
            <CopilotToggle always testID="settings-copilot" />
          </View>
        </Group>
        <SectionHeader testID="settings-group-car" icon="car-outline" title="Coche" subtitle="Sistema de carga de la batería" />
        <VoltageProfileSection />
        <SectionHeader testID="settings-group-recording" icon="radio-button-on-outline" title="Grabación y demo" subtitle="Grabar sesiones y probar sin adaptador" />
        <RecordingSettingsSection />
        <SectionHeader testID="settings-group-developer" icon="code-slash-outline" title="Desarrollador" subtitle="Plegado; no hace falta para usar la app" />
        <Collapsible toggleTestID="settings-developer" testID="settings-developer-body" icon="code-slash-outline" title="Herramientas" subtitle="Registros, Bluetooth manual y lista de códigos">
          <ListRow testID="settings-open-logs" icon="document-text-outline" title="Registros de la app" onPress={() => navigation?.navigate('Logs')} />
          <ListRow testID="settings-open-diagnostic" icon="bluetooth-outline" title="Diagnóstico Bluetooth" subtitle="Conexión manual" onPress={() => navigation?.navigate('Diagnostic')} />
          <ListRow testID="settings-open-engine-codes" icon="list-outline" title="Lista de códigos del motor" subtitle="Resultado de la detección y JSON" onPress={() => navigation?.navigate('EngineCodes')} />
        </Collapsible>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: spacing.xxxl },
  inset: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md }
});
