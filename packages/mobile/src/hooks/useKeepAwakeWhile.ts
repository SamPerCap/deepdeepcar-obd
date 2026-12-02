import { useEffect } from 'react';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';

/**
 * Keeps the screen on while `active` is true and releases it when it turns
 * false or the component unmounts. Used by the live screens while connected:
 * with the screen off Android suspends the JS thread, the polling stops and a
 * drive leaves gaps in the readings and the recording (car bundle 2026-12-02,
 * 37 min without data). A keep-awake failure is ignored: reading continues.
 */
export function useKeepAwakeWhile(active: boolean, tag: string): void {
  useEffect(() => {
    if (!active) return undefined;
    activateKeepAwakeAsync(tag).catch(() => undefined);
    return () => {
      deactivateKeepAwake(tag);
    };
  }, [active, tag]);
}
