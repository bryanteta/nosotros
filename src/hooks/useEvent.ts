import { useCallback, useRef } from 'react';

/** Función que siempre usa lo último pero no cambia de identidad: quien la recibe no se repinta */
export function useEvent<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const latest = useRef(fn);
  latest.current = fn;
  return useCallback((...args: A) => latest.current(...args), []);
}
