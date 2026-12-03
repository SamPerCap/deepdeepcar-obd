import React from 'react';
import { Group, ListRow } from '@/components/ui/SettingsGroup';

/** UI step 4: entry to the PID/DID Explorer from Live and Diagnostics (step 7: group row). SPEC 0058: «Sensores». */
export function ExplorerEntry({ testID, onPress }: { testID: string; onPress: () => void }): React.JSX.Element {
  return (
    <Group>
      <ListRow testID={testID} icon="list-outline" title="Ver todos los sensores" subtitle="Disponibles, protegidos y sin identificar, por categoría o centralita" onPress={onPress} />
    </Group>
  );
}
