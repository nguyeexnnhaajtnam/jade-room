import { useEffect, useMemo } from 'react';

interface Disposable {
  dispose(): void;
}

/**
 * Creates GPU resources once per mount and disposes them on unmount.
 * Use for geometries / materials / textures created imperatively (outside JSX),
 * which React Three Fiber does not dispose automatically.
 */
export function useDisposable<T extends Disposable | Record<string, Disposable>>(factory: () => T, deps: readonly unknown[] = []): T {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const value = useMemo(factory, deps);
  useEffect(
    () => () => {
      if (typeof (value as Disposable).dispose === 'function') (value as Disposable).dispose();
      else for (const v of Object.values(value as Record<string, Disposable>)) v.dispose();
    },
    [value],
  );
  return value;
}
