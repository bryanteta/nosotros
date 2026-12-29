/** Fotos, videos y audios del chat como archivos locales: miniatura ligera primero, original al abrir. */
import * as FS from 'expo-file-system/legacy';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { useSyncExternalStore } from 'react';
import { bucket, miniPath, MINI_COMPRESS, MINI_WIDTH, type Media } from './chatMedia';
import { copyUrl, pullCopy } from './mediaCopy';
import { cachedFile, dropFiles, NotWanted, peek } from './fileCache';
import { allowsAuto, mediaSettings } from './mediaSettings';
import { networkKind } from './network';
import { createSigner, LONG_TTL, SHORT_TTL } from './signedUrls';
import { supabase } from './supabase';

export const links = createSigner(async (paths, ttl) => {
  const { data, error } = await supabase.storage.from(bucket).createSignedUrls(paths, ttl);
  if (error || !data) throw new Error('Sin enlace');
  const byPath = new Map(data.map((d) => [d.path, d.error ? null : d.signedUrl]));
  return paths.map((p) => byPath.get(p) || null);
});

export const autoDownload = () => allowsAuto(mediaSettings(), networkKind());

/** Primero la copia de la emisora; si no está, la nube con enlace firmado (si caducó, lo renueva una vez) */
export async function pull(path: string, target: string, temporary = false): Promise<void> {
  if (!temporary && (await pullCopy(path, target))) return;
  for (let i = 0; i < 2; i += 1) {
    const res = await FS.downloadAsync(await links.get(path, temporary ? SHORT_TTL : LONG_TTL), target);
    if (res.status === 200) return;
    links.forget(path);
    if (res.status < 400 || res.status > 404) break;
  }
  throw new Error('No se pudo descargar.');
}

/** Enlace para reproducir sin descargar antes (videos y audios temporales) */
export async function streamUrl(path: string, temporary: boolean): Promise<string> {
  const copy = temporary ? null : await copyUrl(path);
  return copy ?? links.get(path, temporary ? SHORT_TTL : LONG_TTL);
}

export const peekOriginal = (path: string, temporary = false) => peek(path, temporary);
export function original(path: string, temporary = false, wanted?: () => boolean): Promise<string> {
  return cachedFile(path, (target) => pull(path, target, temporary), { temporary, wanted });
}

export const peekThumb = (path: string, temporary = false) => peek(miniPath(path), temporary);

/**
 * Miniatura de una foto. Las nuevas traen una en el servidor (~25 KB); para las viejas se
 * crea aquí a partir del original, y eso solo si ya está en el teléfono o `allowOriginal`.
 */
export async function thumb(
  media: Media,
  temporary: boolean,
  allowOriginal: boolean,
  wanted?: () => boolean,
): Promise<string> {
  const mini = miniPath(media.path);
  if (media.mini) {
    try {
      return await cachedFile(mini, (target) => pull(mini, target, temporary), { temporary, wanted });
    } catch (e) {
      if (!allowOriginal || e instanceof NotWanted) throw e;
    }
  }
  if (!allowOriginal && !peekOriginal(media.path, temporary)) throw new Error('Sin descarga automática');
  const source = await original(media.path, temporary, wanted);
  return cachedFile(
    mini,
    async (target) => {
      const small = await manipulateAsync(source, [{ resize: { width: MINI_WIDTH } }], {
        compress: MINI_COMPRESS,
        format: SaveFormat.JPEG,
      });
      await FS.moveAsync({ from: small.uri, to: target });
    },
    { temporary },
  );
}

/** Mensaje eliminado u oculto: fuera también del teléfono */
export function forgetMedia(clientId: string) {
  void dropFiles(clientId);
}

// ─── Zona cercana a la pantalla ──────────────────────────────────────────────
// La lista monta filas muy lejos de lo visible. Solo las cercanas pueden descargar.
let near = new Set<string>();
const watchers = new Set<() => void>();
export function setNear(paths: string[]) {
  if (paths.length === near.size && paths.every((p) => near.has(p))) return;
  near = new Set(paths);
  watchers.forEach((w) => w());
}
export const isNear = (path: string) => near.has(path);
const watch = (w: () => void) => {
  watchers.add(w);
  return () => void watchers.delete(w);
};
export const useNear = (path: string) => useSyncExternalStore(watch, () => near.has(path));
