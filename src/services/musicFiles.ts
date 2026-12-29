/** Canciones descargadas por adelantado: la siguiente empieza sin esperar a la red */
import * as FS from 'expo-file-system/legacy';

const DIR = () => `${FS.cacheDirectory}musica/`;
const LIMIT = 300 * 1024 * 1024;
let ready: Promise<Set<string>> | null = null;
let have = new Set<string>();
let working: string | null = null;
let epoch = 0;

function open() {
  ready ??= (async () => {
    await FS.makeDirectoryAsync(DIR(), { intermediates: true }).catch(() => undefined);
    const files = await FS.readDirectoryAsync(DIR()).catch(() => [] as string[]);
    have = new Set(files.filter((f) => f.endsWith('.m4a')).map((f) => f.slice(0, -4)));
    return have;
  })();
  return ready;
}

export const localSong = (id: string) => (have.has(id) ? `${DIR()}${id}.m4a` : null);

async function trim(keep: string) {
  const files = await Promise.all(
    [...have].map(async (id) => ({ id, info: await FS.getInfoAsync(`${DIR()}${id}.m4a`).catch(() => null) })),
  );
  const list = files.flatMap(({ id, info }) => (info?.exists ? [{ id, size: info.size, at: info.modificationTime }] : []));
  let total = list.reduce((n, f) => n + f.size, 0);
  for (const f of list.sort((a, b) => a.at - b.at)) {
    if (total <= LIMIT) return;
    if (f.id === keep) continue;
    have.delete(f.id);
    total -= f.size;
    await FS.deleteAsync(`${DIR()}${f.id}.m4a`, { idempotent: true }).catch(() => undefined);
  }
}

/** Una a la vez. Si falla no importa: esa canción sonará directamente de la emisora */
export async function fetchSong(id: string, url: string): Promise<void> {
  await open();
  if (working || have.has(id)) return;
  working = id;
  const mine = epoch;
  const part = `${DIR()}${id}.part`;
  try {
    const { status } = await FS.downloadAsync(url, part);
    if (status !== 200 || mine !== epoch) throw new Error('No se descargó');
    await FS.moveAsync({ from: part, to: `${DIR()}${id}.m4a` });
    have.add(id);
    await trim(id);
  } catch {
    await FS.deleteAsync(part, { idempotent: true }).catch(() => undefined);
  } finally {
    working = null;
  }
}

export async function clearSongs(): Promise<void> {
  epoch += 1;
  have = new Set();
  ready = null;
  await FS.deleteAsync(DIR(), { idempotent: true }).catch(() => undefined);
}
