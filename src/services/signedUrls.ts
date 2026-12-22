/**
 * Enlaces firmados de Storage: se reutilizan mientras son válidos, las peticiones del
 * mismo archivo se comparten y las que coinciden en el tiempo van en una sola llamada.
 */
export const LONG_TTL = 3600;
export const SHORT_TTL = 60;
const MARGIN_S = 15;
const MAX_LINKS = 300;

export type Sign = (paths: string[], ttl: number) => Promise<(string | null)[]>;
type Waiter = { path: string; ok: (url: string) => void; no: (e: Error) => void };

export function createSigner(sign: Sign, now: () => number = Date.now, waitMs = 12) {
  let links = new Map<string, { url: string; until: number }>();
  let pending = new Map<string, Promise<string>>();
  let batches = new Map<number, Waiter[]>();

  const run = async (ttl: number) => {
    const batch = batches.get(ttl) ?? [];
    batches.delete(ttl);
    try {
      const urls = await sign(batch.map((w) => w.path), ttl);
      batch.forEach((w, i) => {
        const url = urls[i];
        if (url) w.ok(url);
        else w.no(new Error('Archivo no disponible'));
      });
    } catch (e) {
      batch.forEach((w) => w.no(e as Error));
    }
  };

  return {
    get(path: string, ttl: number = LONG_TTL): Promise<string> {
      const key = `${ttl}:${path}`;
      const hit = links.get(key);
      if (hit && hit.until > now()) return Promise.resolve(hit.url);
      links.delete(key);
      const same = pending.get(key);
      if (same) return same;
      // Si se vacía mientras se pide, el resultado va a los mapas viejos y no se reutiliza
      const store = links;
      const inFlight = pending;
      const asked = now();
      const request = new Promise<string>((ok, no) => {
        const batch = batches.get(ttl);
        if (batch) batch.push({ path, ok, no });
        else {
          batches.set(ttl, [{ path, ok, no }]);
          setTimeout(() => void run(ttl), waitMs);
        }
      })
        .then((url) => {
          store.set(key, { url, until: asked + (ttl - MARGIN_S) * 1000 });
          if (store.size > MAX_LINKS) store.delete(store.keys().next().value as string);
          return url;
        })
        .finally(() => inFlight.delete(key));
      pending.set(key, request);
      return request;
    },
    /** El servidor rechazó el enlace o el archivo ya no existe */
    forget(path: string) {
      for (const ttl of [LONG_TTL, SHORT_TTL]) links.delete(`${ttl}:${path}`);
    },
    clear() {
      links = new Map();
      pending = new Map();
    },
  };
}
