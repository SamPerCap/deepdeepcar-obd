import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMeta } from '@/lib/error_meta';
import { humanizeError } from '@/lib/humanize_error';
import { logError } from '@/lib/logger';
import { hapticError, hapticSuccess } from '@/lib/haptics';

/**
 * Screen async action: busy/result/error state and protection against
 * setState after unmount (leaks, §12). `onResult` is called even if the screen
 * was closed (report 0053 still saves the result).
 */
export function useAsyncAction<T>(tag: string, run: () => Promise<T>, onResult?: (r: T) => void): {
  busy: boolean;
  result: T | null;
  error: string | null;
  trigger: () => void;
} {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    []
  );
  const trigger = useCallback(() => {
    setBusy(true);
    setError(null);
    run()
      .then((r) => {
        onResult?.(r);
        if (mounted.current) {
          setResult(r);
          hapticSuccess();
        }
      })
      .catch((e: unknown) => {
        logError(tag, 'action failed', errorMeta(e));
        if (mounted.current) {
          setError(humanizeError(e));
          hapticError();
        }
      })
      .finally(() => mounted.current && setBusy(false));
  }, [run, tag, onResult]);
  return { busy, result, error, trigger };
}
