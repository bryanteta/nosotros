import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as FS from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import { fromByteArray, toByteArray } from 'base64-js';
import { decode, encode } from 'fast-png';
import { cutout, type Sticker } from './stickerLogic';
import { supabase } from './supabase';
import { newClientId } from './chatLogic';
import { bucket } from './chatMedia';
import { cachedFile, dropFiles, peek } from './fileCache';
import { original, pull } from './mediaFiles';

const remove = (uri: string) => FS.deleteAsync(uri, { idempotent: true }).catch(() => {});
export async function photoSource(uri: string) {
  const img = await manipulateAsync(uri, [{ resize: { width: 384 } }], { format: SaveFormat.PNG, base64: true });
  await remove(img.uri);
  if (!img.base64 || img.height > 1600) throw Error('Elige una foto menos alargada.');
  return img.base64;
}
export async function chatSource(path: string) {
  return photoSource(await original(path));
}
export function transparent(base: string, tolerance: number) {
  const { data, width, height, channels, depth } = decode(toByteArray(base));
  if (depth !== 8 || channels < 3) throw Error('No se puede recortar esta imagen.');
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const k = i * channels;
    rgba[i * 4] = data[k];
    rgba[i * 4 + 1] = data[k + 1];
    rgba[i * 4 + 2] = data[k + 2];
    rgba[i * 4 + 3] = channels === 4 ? data[k + 3] : 255;
  }
  const pixels = cutout(rgba, width, height, tolerance);
  if (!pixels.some((v, i) => i % 4 === 3 && v > 0))
    throw Error('El fondo y el sujeto se parecen demasiado. Prueba el recorte suave.');
  return fromByteArray(encode({ width, height, data: pixels, channels: 4, depth: 8 }));
}
export async function createSticker(
  couple: string,
  uid: string,
  base: string,
  options: Pick<Sticker, 'pack' | 'label' | 'animated' | 'color'>,
) {
  const tmp = FS.cacheDirectory + newClientId() + '.png';
  let converted: string | undefined;
  try {
    await FS.writeAsStringAsync(tmp, base, { encoding: FS.EncodingType.Base64 });
    const webp = Platform.OS === 'android';
    const result = await manipulateAsync(tmp, [], {
      format: webp ? SaveFormat.WEBP : SaveFormat.PNG,
      compress: 0.82,
      base64: true,
    });
    converted = result.uri;
    if (!result.base64 || result.base64.length > 1000000)
      throw Error('La imagen pesa demasiado. Prueba otro recorte.');
    const ext = webp ? 'webp' : 'png';
    const path = couple + '/' + uid + '/stickers/' + newClientId() + '.' + ext;
    const upload = await supabase.storage
      .from(bucket)
      .upload(path, toByteArray(result.base64).buffer as ArrayBuffer, {
        contentType: 'image/' + ext,
        upsert: false,
      });
    if (upload.error)
      throw Error('No se pudo subir el sticker. Revisa la conexión y la configuración de Storage.');
    const { data, error } = await supabase
      .from('chat_stickers')
      .insert({ couple_id: couple, path, ...options })
      .select('*')
      .single();
    if (error) throw Error('No se pudo guardar en la colección.');
    return data as Sticker;
  } finally {
    await remove(tmp);
    if (converted) await remove(converted);
  }
}
export async function library(couple: string) {
  const { data, error } = await supabase
    .from('chat_stickers')
    .select('*')
    .eq('couple_id', couple)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data as Sticker[];
}
// Los stickers usan la caché común del chat: mismo límite, y se borran al cerrar sesión o
// desvincularse. Se muestran desde el disco, sin pasar por base64 en JavaScript.

/** Archivo ya disponible (sin esperar), para pintar sin parpadeo */
export const cachedSticker = (path: string): string | undefined => peek(path);
export const forgetSticker = (path: string) => dropFiles(path);
export const stickerFile = (path: string): Promise<string> =>
  cachedFile(path, async (target) => {
    await pull(path, target);
    const info = await FS.getInfoAsync(target);
    if (!info.exists || info.size > 800000) throw Error();
  });
