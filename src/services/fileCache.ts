/**
 * Archivos del chat en el almacenamiento privado de la app (nunca en la galería).
 *
 * - chat-media/<usuario>_<pareja>/  caché persistente con límite y LRU
 * - chat-temp/                      mensajes temporales: se vacía al salir del chat y al abrir la app
 *
 * Los archivos de una sola visualización no pasan por aquí (ver Once.tsx).
 */
import * as FS from 'expo-file-system/legacy';
import { toEvict, totalSize, type CacheEntry } from './lru';

const ROOT = () => `${FS.cacheDirectory}chat-media/`;
const TEMP = () => `${FS.cacheDirectory}chat-temp/`;
/** Caché HTTP de las imágenes de React Native (fotos compartidas de la nube) */
const HTTP_IMAGES = () => `${FS.cacheDirectory}image_cache`;
const INDEX = 'index.json';
const PARALLEL = 3;

type Scope = { id: string; dir: string; entries: Map<string, CacheEntry>; loaded: Promise<void> };
type Job = { start: () => void; wanted: (() => boolean)[]; cancel: () => void };
export type Fetcher = (target: string) => Promise<void>;
export interface FileOptions {
  /** true: no debe quedar en la caché persistente */
  temporary?: boolean;
  /** Si nadie lo quiere ya cuando le toca el turno, no se descarga */
  wanted?: () => boolean;
}

let scope: Scope | null = null;
let limit = 150 * 1024 * 1024;
let seq = 0;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let temp = new Map<string, string>();
let tempReady: Promise<unknown> | null = null;
let epoch = 0;
let tempEpoch = 0;
const pending = new Map<string, { promise: Promise<string>; job: Job }>();
const queue: Job[] = [];
let active = 0;

const nameOf = (key: string) => key.replace(/[^a-zA-Z0-9.-]/g, '_');
const remove = (uri: string) => FS.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
const makeDir = (uri: string) => FS.makeDirectoryAsync(uri, { intermediates: true }).catch(() => undefined);

export class NotWanted extends Error {}

function saveIndexSoon(s: Scope) {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (scope === s) void FS.writeAsStringAsync(s.dir + INDEX, JSON.stringify([...s.entries])).catch(() => undefined);
  }, 1500);
}

async function load(s: Scope) {
  // Aislamiento: en el teléfono solo queda la carpeta de este usuario con esta pareja
  const folders = await FS.readDirectoryAsync(ROOT()).catch(() => null);
  if (!folders) {
    // Primera vez con esta versión: restos que antes no tenían límite ni limpieza
    await Promise.all([remove(`${FS.cacheDirectory}stickers`), remove(HTTP_IMAGES())]);
  }
  await Promise.all((folders ?? []).filter((f) => f !== s.id).map((f) => remove(ROOT() + f)));
  await makeDir(s.dir);
  const files = await FS.readDirectoryAsync(s.dir).catch(() => [] as string[]);
  let known = new Map<string, CacheEntry>();
  try {
    if (files.includes(INDEX)) known = new Map(JSON.parse(await FS.readAsStringAsync(s.dir + INDEX)));
  } catch {
    // índice dañado: se reconstruye con los archivos
  }
  await Promise.all(
    files.map(async (f) => {
      if (f === INDEX || s.entries.has(f)) return;
      if (f.endsWith('.part')) return void remove(s.dir + f);
      const hit = known.get(f);
      if (hit && Number.isFinite(hit.size) && Number.isFinite(hit.at)) return void s.entries.set(f, hit);
      const info = await FS.getInfoAsync(s.dir + f).catch(() => null);
      if (info?.exists) s.entries.set(f, { size: info.size, at: info.modificationTime * 1000 });
    }),
  );
  if (scope === s) await trim(s);
}

async function trim(s: Scope, keep?: string) {
  const out = toEvict(s.entries, limit, keep);
  for (const f of out) s.entries.delete(f);
  await Promise.all(out.map((f) => remove(s.dir + f)));
  saveIndexSoon(s);
}

function freshTemp() {
  tempReady ??= remove(TEMP()).then(() => makeDir(TEMP()));
  return tempReady;
}

/** Prepara la caché de este usuario y pareja. Se puede llamar varias veces. */
export function openCache(uid: string, coupleId: string): Promise<void> {
  const id = nameOf(`${uid}_${coupleId}`);
  if (scope?.id === id) return scope.loaded;
  void freshTemp();
  // Copias que el selector de fotos deja al elegir archivos (ya se subieron)
  void remove(`${FS.cacheDirectory}ImagePicker`);
  const s: Scope = { id, dir: `${ROOT()}${id}/`, entries: new Map(), loaded: Promise.resolve() };
  scope = s;
  epoch += 1;
  pending.clear();
  s.loaded = load(s).catch(() => undefined);
  return s.loaded;
}

/** Archivo ya disponible, sin esperar (para pintar sin parpadeo) */
export function peek(key: string, temporary = false): string | undefined {
  const name = nameOf(key);
  const volatile = temp.get(name);
  if (temporary) return volatile;
  const hit = scope?.entries.get(name);
  if (!scope || !hit) return undefined;
  hit.at = Date.now();
  saveIndexSoon(scope);
  return scope.dir + name;
}

function pump() {
  while (active < PARALLEL && queue.length) {
    const job = queue.shift()!;
    if (job.wanted.some((w) => w())) job.start();
    else job.cancel();
  }
}

/** Da turno a la descarga: pocas a la vez, y ninguna que ya no haga falta */
function enqueue(wanted: () => boolean, work: () => Promise<string>): { promise: Promise<string>; job: Job } {
  let job!: Job;
  const promise = new Promise<string>((ok, no) => {
    job = {
      wanted: [wanted],
      cancel: () => no(new NotWanted('Ya no hace falta')),
      start: () => {
        active += 1;
        work()
          .then(ok, no)
          .finally(() => {
            active -= 1;
            pump();
          });
      },
    };
  });
  queue.push(job);
  return { promise, job };
}

const always = () => true;

/** Devuelve el archivo local; si falta, lo obtiene una sola vez aunque lo pidan varios. */
export async function cachedFile(key: string, fetcher: Fetcher, options: FileOptions = {}): Promise<string> {
  const { temporary = false, wanted = always } = options;
  const s = scope;
  if (!s) throw new Error('Caché cerrada');
  await (temporary ? freshTemp() : s.loaded);
  if (scope !== s) throw new Error('Caché cerrada');
  const hit = peek(key, temporary);
  if (hit) return hit;
  const name = nameOf(key);
  if (!temporary && temp.has(name)) {
    await adopt(key, temp.get(name)!);
    const moved = peek(key);
    if (moved) return moved;
  }
  const id = (temporary ? 't:' : 'p:') + name;
  const same = pending.get(id);
  if (same) {
    same.job.wanted.push(wanted);
    return same.promise;
  }
  const mine = epoch;
  const mineTemp = tempEpoch;
  const stale = () => mine !== epoch || (temporary && mineTemp !== tempEpoch);
  const entry = enqueue(wanted, async () => {
    const dir = temporary ? TEMP() : s.dir;
    seq += 1;
    const part = `${dir}${name}.${seq}.part`;
    try {
      if (stale()) throw new Error('Caché cerrada');
      await fetcher(part);
      const info = await FS.getInfoAsync(part);
      if (stale() || !info.exists || !info.size) throw new Error('Descarga incompleta');
      await FS.moveAsync({ from: part, to: dir + name });
      if (stale()) {
        await remove(dir + name);
        throw new Error('Caché cerrada');
      }
      if (temporary) temp.set(name, dir + name);
      else {
        s.entries.set(name, { size: info.size, at: Date.now() });
        await trim(s, name);
      }
      return dir + name;
    } catch (e) {
      await remove(part);
      throw e;
    }
  });
  pending.set(id, entry);
  const done = () => {
    if (pending.get(id) === entry) pending.delete(id);
  };
  entry.promise.then(done, done);
  pump();
  return entry.promise;
}

/** Guarda una copia de un archivo que ya está en el teléfono (lo que acabo de enviar) */
export async function adopt(key: string, uri: string, temporary = false): Promise<void> {
  await cachedCopy(key, uri, temporary).catch(() => undefined);
}

async function cachedCopy(key: string, uri: string, temporary: boolean) {
  const s = scope;
  if (!s) return;
  const mine = epoch;
  const mineTemp = tempEpoch;
  await (temporary ? freshTemp() : s.loaded);
  const name = nameOf(key);
  const target = (temporary ? TEMP() : s.dir) + name;
  await FS.copyAsync({ from: uri, to: target });
  const info = await FS.getInfoAsync(target);
  if (mine !== epoch || (temporary && mineTemp !== tempEpoch)) return void (await remove(target));
  if (!info.exists) return;
  if (temporary) temp.set(name, target);
  else {
    s.entries.set(name, { size: info.size, at: Date.now() });
    await trim(s, name);
  }
}

/** Borra lo guardado cuyo nombre contenga este texto (el id del mensaje o la ruta) */
export async function dropFiles(match: string): Promise<void> {
  const part = nameOf(match);
  if (!part) return;
  const doomed: string[] = [];
  if (scope) {
    for (const name of [...scope.entries.keys()]) {
      if (!name.includes(part)) continue;
      scope.entries.delete(name);
      doomed.push(scope.dir + name);
    }
    if (doomed.length) saveIndexSoon(scope);
  }
  for (const [name, uri] of [...temp]) {
    if (!name.includes(part)) continue;
    temp.delete(name);
    doomed.push(uri);
  }
  await Promise.all(doomed.map(remove));
}

/** Al salir del chat: fuera todo lo temporal */
export async function clearTemp(): Promise<void> {
  tempEpoch += 1;
  temp = new Map();
  tempReady = null;
  await freshTemp();
}

export function setCacheLimit(bytes: number): Promise<void> {
  limit = bytes;
  return scope ? trim(scope) : Promise.resolve();
}

/** Espacio que ocupan los archivos guardados, en bytes */
export async function cacheUsage(): Promise<number> {
  await scope?.loaded;
  const http = await FS.getInfoAsync(HTTP_IMAGES()).catch(() => null);
  return (scope ? totalSize(scope.entries.values()) : 0) + (http?.exists ? http.size : 0);
}

/** Vacía la caché; la sesión sigue y los archivos se vuelven a descargar al verlos */
export async function clearCache(): Promise<void> {
  const s = scope;
  epoch += 1;
  pending.clear();
  if (saveTimer) clearTimeout(saveTimer);
  if (s) {
    await s.loaded;
    s.entries.clear();
  }
  await Promise.all([clearTemp(), remove(ROOT()), remove(HTTP_IMAGES())]);
  if (s && scope === s) await makeDir(s.dir);
}

/** Cerrar sesión, desvincularse o borrar la cuenta: no queda nada en el teléfono */
export async function closeCache(): Promise<void> {
  const loading = scope?.loaded;
  scope = null;
  epoch += 1;
  pending.clear();
  if (saveTimer) clearTimeout(saveTimer);
  await loading;
  await Promise.all([
    clearTemp(),
    remove(ROOT()),
    remove(HTTP_IMAGES()),
    remove(`${FS.cacheDirectory}ImagePicker`),
    remove(`${FS.cacheDirectory}ImageManipulator`),
  ]);
}
