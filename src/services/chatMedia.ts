import { getThumbnailAsync } from 'expo-video-thumbnails';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import { fetch as nativeFetch } from 'expo/fetch';
import { CHUNK, sendChunks } from './chatChunks';
import * as FS from 'expo-file-system/legacy';
import { SUPABASE } from '../config/supabase';
import { supabase } from './supabase';
import { newClientId } from './chatLogic';
import { adopt } from './fileCache';

export type Media = {
  type: 'voice' | 'image' | 'video';
  path: string;
  duration?: number;
  once?: boolean;
  cover?: string;
  /** La foto tiene una miniatura ligera en el servidor (miniPath) */
  mini?: boolean;
  /** Ondas de una nota de voz (voiceWave.ts) */
  wave?: string;
};
export const bucket = 'chat-private';
export const MAX_BYTES = 50 * 1024 * 1024;
/** El archivo ya había llegado y solo se perdió la respuesta: el reintento cuenta como subido */
const already = (status: number, body: string) =>
  (status === 400 || status === 409) && /duplicate|already exists/i.test(body);
export const MINI_WIDTH = 480;
export const MINI_COMPRESS = 0.6;
export const miniPath = (path: string) => path.replace(/\.[a-z0-9]+$/i, '-mini.jpg');

type Session = { access_token: string };
/** Sube la miniatura. Si falla, la foto se envía igual y cada teléfono crea la suya. */
async function sendMini(uri: string, path: string, session: Session): Promise<boolean> {
  let small: string | undefined;
  try {
    small = (
      await manipulateAsync(uri, [{ resize: { width: MINI_WIDTH } }], {
        compress: MINI_COMPRESS,
        format: SaveFormat.JPEG,
      })
    ).uri;
    await adopt(miniPath(path), small, true);
    const res = await FS.uploadAsync(SUPABASE.url + '/storage/v1/object/' + bucket + '/' + miniPath(path), small, {
      uploadType: FS.FileSystemUploadType.BINARY_CONTENT,
      httpMethod: 'POST',
      headers: {
        Authorization: 'Bearer ' + session.access_token,
        apikey: SUPABASE.publishableKey,
        'Content-Type': 'image/jpeg',
      },
    });
    return (res.status >= 200 && res.status < 300) || already(res.status, res.body);
  } catch {
    return false;
  } finally {
    if (small) void FS.deleteAsync(small, { idempotent: true }).catch(() => undefined);
  }
}

export async function upload(
  uri: string,
  type: Media['type'],
  couple: string,
  uid: string,
  signal: AbortSignal,
  progress: (percent: number) => void,
  duration?: number,
  once = false,
  /** El mismo id en cada reintento: no se duplican archivos ni mensajes */
  clientId = newClientId(),
) {
  const info = await FS.getInfoAsync(uri);
  if (!info.exists || !info.size || info.size > MAX_BYTES)
    throw Error('Elige un archivo válido de hasta 50 MB.');
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (signal.aborted || session?.user.id !== uid) throw Error('Sesión interrumpida.');
  const ext = type === 'image' ? 'jpg' : type === 'voice' ? 'm4a' : /\.mov$/i.test(uri) ? 'mov' : 'mp4';
  const mime = { jpg: 'image/jpeg', mov: 'video/quicktime', mp4: 'video/mp4', m4a: 'audio/mp4' }[ext];
  const path = couple + '/' + uid + '/' + clientId + '.' + ext;
  let cover: string | undefined;
  if (type === 'video' && !once) {
    try {
      const raw = await getThumbnailAsync(uri, { time: 0 });
      try {
        const small = await manipulateAsync(raw.uri, [{ resize: { width: 128 } }], {
          compress: 0.48,
          format: SaveFormat.JPEG,
          base64: true,
        });
        if (small.base64 && small.base64.length <= 12000) cover = small.base64;
        await FS.deleteAsync(small.uri, { idempotent: true });
      } finally {
        await FS.deleteAsync(raw.uri, { idempotent: true });
      }
    } catch {
      /* Si no hay códec compatible se muestra el botón de reproducción. */
    }
  }
  if (signal.aborted) throw Error('Cancelado');
  // Lo que acabo de enviar no hace falta descargarlo. Se deja en la carpeta temporal: pasa a la
  // caché solo cuando se confirma que el mensaje no es temporal. Lo de una sola vez, nunca.
  if (!once) await adopt(path, uri, true);
  const miniSent = type === 'image' && !once ? sendMini(uri, path, session) : Promise.resolve(false);
  const attached = async () => ({
    clientId,
    media: { type, path, duration, once, cover, mini: (await miniSent) || undefined },
  });
  if (info.size > CHUNK) {
    const endpoint = SUPABASE.url + '/storage/v1/upload/resumable';
    const headers = {
      Authorization: 'Bearer ' + session.access_token,
      apikey: SUPABASE.publishableKey,
      'Tus-Resumable': '1.0.0',
    };
    const metadata = {
      bucketName: once ? 'chat-once' : bucket,
      objectName: path,
      contentType: mime,
      cacheControl: '0',
    };
    const creation = await nativeFetch(endpoint, {
      method: 'POST',
      signal,
      headers: {
        ...headers,
        'Upload-Length': String(info.size),
        'Upload-Metadata': Object.entries(metadata)
          .map(([k, v]) => k + ' ' + btoa(v))
          .join(','),
      },
    });
    const location = creation.headers.get('location');
    if (!creation.ok && already(creation.status, await creation.text())) return await attached();
    if (!creation.ok || !location) throw Error('No se pudo iniciar la subida.');
    const url = new URL(location, endpoint);
    if (url.origin !== new URL(endpoint).origin || !url.pathname.startsWith('/storage/v1/upload/resumable/'))
      throw Error('Servidor de archivos inesperado.');
    async function request(method: string, offset?: number, body?: Uint8Array<ArrayBuffer>) {
      const response = await nativeFetch(url.href, {
        method,
        signal,
        body,
        headers: {
          ...headers,
          ...(body ? { 'Upload-Offset': String(offset), 'Content-Type': 'application/offset+octet-stream' } : {}),
        },
      });
      if (!response.ok || !response.headers.has('upload-offset')) throw Error('No se pudo confirmar el bloque.');
      return Number(response.headers.get('upload-offset'));
    }
    const file = new File(uri).open();
    try {
      await sendChunks(
        info.size,
        async (offset, length) => {
          file.offset = offset;
          return request('PATCH', offset, file.readBytes(length));
        },
        () => request('HEAD'),
        signal,
        progress,
      );
    } finally {
      file.close();
    }
    return await attached();
  }
  const task = FS.createUploadTask(
    SUPABASE.url + '/storage/v1/object/' + (once ? 'chat-once' : bucket) + '/' + path,
    uri,
    {
      uploadType: FS.FileSystemUploadType.BINARY_CONTENT,
      httpMethod: 'POST',
      headers: {
        Authorization: 'Bearer ' + session.access_token,
        apikey: SUPABASE.publishableKey,
        'Content-Type': mime,
      },
    },
    (p) => progress(Math.min(99, Math.round((100 * p.totalBytesSent) / info.size))),
  );
  const cancel = () => {
    void task.cancelAsync().catch(() => undefined);
  };
  signal.addEventListener('abort', cancel);
  try {
    const result = await task.uploadAsync();
    if (!result || ((result.status < 200 || result.status >= 300) && !already(result.status, result.body)))
      throw Error('No se pudo subir. Revisa la conexión y el almacenamiento.');
    return await attached();
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
