/** Conecta la cola de subidas (uploadQueue.ts) con los archivos del teléfono y Supabase. */
import * as FS from 'expo-file-system/legacy';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { useSyncExternalStore } from 'react';
import type { ChatOutboxItem } from '../types/chat';
import { friendly } from '../utils/errors';
import { retryDelay } from './backoff';
import { insertMessage } from './chat';
import { CHUNK } from './chatChunks';
import { MAX_BYTES, upload } from './chatMedia';
import { loadOutbox, saveOutbox } from './chatStorage';
import { createUploads, UploadRejected } from './uploadQueue';

/** Copias listas para enviar. En la caché privada: el sistema puede vaciarla y no entra en respaldos */
const DIR = () => `${FS.cacheDirectory}chat-uploads/`;
const remove = (uri: string) => FS.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
type Ready = Pick<ChatOutboxItem, 'clientId' | 'upload'>;
const extension = (item: Ready) =>
  item.upload?.type === 'image' ? 'jpg' : /\.mov$/i.test(item.upload?.uri ?? '') ? 'mov' : 'mp4';
export const readyFile = (item: Ready) => `${DIR()}${item.clientId}.${extension(item)}`;
/** Sin avance durante este tiempo se da por muerta (cambio de red) y se reintenta */
const STALL_MS = 60_000;
const STALL_CHUNK_MS = 180_000;

const exists = async (uri: string) => {
  const info = await FS.getInfoAsync(uri).catch(() => null);
  return info?.exists && info.size ? info.size : 0;
};

async function prepare(item: ChatOutboxItem): Promise<string> {
  const spec = item.upload!;
  const target = readyFile(item);
  if (await exists(target)) return target;
  const size = await exists(spec.uri);
  if (!size) throw new UploadRejected('El archivo ya no está en el teléfono. Elígelo otra vez.');
  if (spec.type === 'video' && size > MAX_BYTES) throw new UploadRejected('Pesa más de 50 MB. Elige un video más corto.');
  await FS.makeDirectoryAsync(DIR(), { intermediates: true }).catch(() => undefined);
  if (spec.type === 'image') {
    const { uri } = await manipulateAsync(
      spec.uri,
      (spec.width ?? 0) > (spec.maxWidth ?? Infinity) ? [{ resize: { width: spec.maxWidth } }] : [],
      { format: SaveFormat.JPEG, compress: spec.compress ?? 0.8 },
    );
    // Se mueve ya terminada: un corte a la mitad no deja una foto incompleta con el nombre bueno
    await FS.moveAsync({ from: uri, to: target });
  } else await FS.copyAsync({ from: spec.uri, to: target });
  // Solo la copia que hizo el selector: el original de la galería no se toca
  if (FS.cacheDirectory && spec.uri.startsWith(FS.cacheDirectory)) await remove(spec.uri);
  return target;
}

export const uploads = createUploads({
  prepare,
  async send(item, uri, signal, progress) {
    const spec = item.upload!;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    signal.addEventListener('abort', cancel);
    const patience = (await exists(uri)) > CHUNK ? STALL_CHUNK_MS : STALL_MS;
    let timer = setTimeout(cancel, patience);
    try {
      const { media } = await upload(
        uri,
        spec.type,
        item.coupleId,
        item.senderId,
        controller.signal,
        (n) => {
          clearTimeout(timer);
          timer = setTimeout(cancel, patience);
          progress(n);
        },
        spec.duration,
        spec.once,
        item.clientId,
      );
      return media;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
    }
  },
  clean(item) {
    if (!item.upload) return;
    void remove(readyFile(item));
    if (FS.cacheDirectory && item.upload.uri.startsWith(FS.cacheDirectory)) void remove(item.upload.uri);
  },
  explain: (e) => friendly(e, 'No se pudo subir. Toca para reintentar.'),
  delay: retryDelay,
  async orphan(item, media) {
    // Se salió del chat mientras subía: el mensaje se envía igual
    const change = async (fn: (list: ChatOutboxItem[]) => ChatOutboxItem[]) => {
      if (!uploads.hasOwner()) await saveOutbox(item.senderId, item.coupleId, fn(await loadOutbox(item.senderId, item.coupleId)));
    };
    try {
      await insertMessage({ ...item, media });
      await change((list) => list.filter((o) => o.clientId !== item.clientId));
      if (!uploads.hasOwner()) uploads.drop(item);
    } catch {
      // Se queda en la cola, ya subido: saldrá al volver al chat
      await change((list) => list.map((o) => (o.clientId === item.clientId ? { ...o, media } : o)));
    }
  },
}, 2);

export const useUpload = (clientId: string) => useSyncExternalStore(uploads.subscribe, () => uploads.state(clientId));

const idOf = (file: string) => file.replace(/\.[^.]+$/, '');
/** Copias de envíos que ya no están en la cola (la app se cerró a la mitad) */
export async function sweepUploads(keep: string[]): Promise<void> {
  const files = await FS.readDirectoryAsync(DIR()).catch(() => [] as string[]);
  await Promise.all(files.filter((f) => !keep.includes(idOf(f)) && !uploads.state(idOf(f))).map((f) => remove(DIR() + f)));
}

/** Cerrar sesión o desvincularse: nada sigue subiendo ni queda en el teléfono */
export async function clearUploads(): Promise<void> {
  uploads.stopAll();
  await remove(DIR());
}
