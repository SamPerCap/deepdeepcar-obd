import React from 'react';
import { Group, ListRow } from '@/components/ui/SettingsGroup';

/** UI step 4: entry to the PID/DID Explorer from Home, Live and Diagnostics (step 7: group row). */
export function ExplorerEntry({ testID, onPress }: { testID: string; onPress: () => void }): React.JSX.Element {
  return (
    <Group>
      <ListRow testID={testID} icon="list-outline" title="Explorar datos del coche" subtitle="Todo lo que ofrece tu centralita" onPress={onPress} />
    </Group>
  );
}
