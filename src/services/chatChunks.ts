/** Supabase TUS exige bloques de 6 MiB salvo el último. Reanuda en la misma sesión. */
export const CHUNK = 6 * 1024 * 1024;
export async function sendChunks(
  size: number,
  write: (offset: number, length: number) => Promise<number>,
  head: () => Promise<number>,
  signal: AbortSignal,
  progress: (percent: number) => void,
  delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
) {
  let offset = 0;
  let retries = 0;
  while (offset < size) {
    if (signal.aborted) throw Error('Cancelado');
    const length = Math.min(CHUNK, size - offset);
    try {
      const next = await write(offset, length);
      if (next !== offset + length) throw Error('Bloque incompleto');
      offset = next;
      retries = 0;
    } catch {
      for (;;) {
        if (signal.aborted || retries >= 4) throw Error('Se interrumpió la subida. Inténtalo de nuevo.');
        await delay(1000 * 2 ** retries++);
        if (signal.aborted) throw Error('Cancelado');
        const remote = await head().catch(() => NaN);
        if (!Number.isSafeInteger(remote) || remote < offset || remote > offset + length) continue;
        offset = remote;
        break;
      }
    }
    progress(Math.min(99, Math.round((100 * offset) / size)));
  }
}
