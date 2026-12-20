import * as FS from 'expo-file-system/legacy';
import { SUPABASE } from '../config/supabase';
import { supabase } from './supabase';
import { newClientId } from './chatLogic';

export type Media = { type: 'voice' | 'image' | 'video'; path: string; duration?: number };
export const bucket = 'chat-private';

export async function upload(
  uri: string,
  type: Media['type'],
  couple: string,
  uid: string,
  signal: AbortSignal,
  progress: (percent: number) => void,
  duration?: number,
) {
  const info = await FS.getInfoAsync(uri);
  if (!info.exists || !info.size || info.size > 50 * 1024 * 1024)
    throw Error('Elige un archivo válido de hasta 50 MB.');
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (signal.aborted || session?.user.id !== uid) throw Error('Sesión interrumpida.');
  const ext = type === 'image' ? 'jpg' : type === 'voice' ? 'm4a' : /\.mov$/i.test(uri) ? 'mov' : 'mp4';
  const mime = { jpg: 'image/jpeg', mov: 'video/quicktime', mp4: 'video/mp4', m4a: 'audio/mp4' }[ext];
  const clientId = newClientId();
  const path = couple + '/' + uid + '/' + clientId + '.' + ext;
  const task = FS.createUploadTask(
    SUPABASE.url + '/storage/v1/object/' + bucket + '/' + path,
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
    if (!result || result.status < 200 || result.status >= 300)
      throw Error('No se pudo subir. Revisa la conexión y el almacenamiento.');
    return { clientId, media: { type, path, duration } };
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
