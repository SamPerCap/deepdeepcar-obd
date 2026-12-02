import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMeta } from '@/lib/error_meta';
import { humanizeError } from '@/lib/humanize_error';
import { logError } from '@/lib/logger';
import { hapticError, hapticSuccess } from '@/lib/haptics';

/**
 * Acción asíncrona de pantalla: estado busy/result/error y protección contra
 * setState tras desmontar (fugas, §12). `onResult` se llama aunque la pantalla
 * se haya cerrado (el informe 0053 guarda el resultado igualmente).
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
