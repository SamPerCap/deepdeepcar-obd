import React from 'react';
import { Group, ListRow } from '@/components/ui/SettingsGroup';

/** UI paso 4: acceso al Explorador de PIDs/DIDs desde Home, En vivo y Diagnóstico (paso 7: fila de grupo). */
export function ExplorerEntry({ testID, onPress }: { testID: string; onPress: () => void }): React.JSX.Element {
  return (
    <Group>
      <ListRow testID={testID} icon="list-outline" title="Explorar datos del coche" subtitle="Todo lo que ofrece tu centralita" onPress={onPress} />
    </Group>
  );
}
