/**
 * React Native no pone límite de tiempo a las peticiones: al pasar de WiFi a datos una petición
 * podía quedarse colgada varios minutos y bloquear la cola de mensajes. Aquí se corta y se reintenta.
 */
export const REQUEST_TIMEOUT_MS = 20_000;
/** Subir un archivo pequeño (stickers) puede tardar más con mala señal */
export const FILE_TIMEOUT_MS = 120_000;

type Fetch = typeof fetch;

export const timeoutFor = (url: string, method = 'GET') =>
  /\/storage\/v1\/object\//.test(url) && /^(POST|PUT)$/i.test(method) && !/\/object\/sign\//.test(url)
    ? FILE_TIMEOUT_MS
    : REQUEST_TIMEOUT_MS;

export function timedFetch(base: Fetch): Fetch {
  return async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const controller = new AbortController();
    const outer = init?.signal;
    const cancel = () => controller.abort();
    let late = false;
    const timer = setTimeout(
      () => {
        late = true;
        cancel();
      },
      timeoutFor(url, init?.method),
    );
    if (outer?.aborted) cancel();
    else outer?.addEventListener('abort', cancel);
    try {
      return await base(input, { ...init, signal: controller.signal });
    } catch (e) {
      throw late ? new TypeError('Network request timed out') : e;
    } finally {
      clearTimeout(timer);
      outer?.removeEventListener('abort', cancel);
    }
  };
}
