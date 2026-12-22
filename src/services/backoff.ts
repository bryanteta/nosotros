export const BACKOFF_BASE_MS = 2_000;
export const BACKOFF_MAX_MS = 5 * 60_000;

/**
 * Espera antes del siguiente reintento: 2 s, 4 s, 8 s… hasta 5 min, con ±25 % al azar
 * para que los dos teléfonos no reintenten a la vez cuando vuelve el servidor.
 */
export function retryDelay(failures: number, random: () => number = Math.random): number {
  const base = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, failures - 1));
  return Math.round(base * (0.75 + random() * 0.5));
}
