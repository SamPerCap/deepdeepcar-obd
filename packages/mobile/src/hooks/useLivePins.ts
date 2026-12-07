import { useCallback, useEffect } from 'react';
import { useLivePinsStore } from '@/store/live_pins_store';
import type { PinSize } from '@/lib/live_pins';

export interface UseLivePins {
  large: string[];
  small: string[];
  sizeOf: (ref: string) => PinSize | undefined;
  pin: (ref: string, size: PinSize) => boolean;
  unpin: (ref: string) => void;
  /** Row/tile toggle: unpinned → small; pinned at any size → unpinned. */
  toggleSmall: (ref: string) => void;
}

/** SPEC 0074: «Fijar en En vivo» from any screen. Hydrates the shared store once. */
export function useLivePins(): UseLivePins {
  const large = useLivePinsStore((s) => s.large);
  const small = useLivePinsStore((s) => s.small);
  const hydrate = useLivePinsStore((s) => s.hydrate);
  const pin = useLivePinsStore((s) => s.pin);
  const unpin = useLivePinsStore((s) => s.unpin);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const sizeOf = useCallback(
    (ref: string): PinSize | undefined => (large.includes(ref) ? 'large' : small.includes(ref) ? 'small' : undefined),
    [large, small]
  );
  const toggleSmall = useLivePinsStore((s) => s.toggleSmall);
  return { large, small, sizeOf, pin, unpin, toggleSmall };
}
