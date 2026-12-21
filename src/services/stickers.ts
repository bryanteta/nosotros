import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as FS from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import { fromByteArray, toByteArray } from 'base64-js';
import { decode, encode } from 'fast-png';
import { cutout, type Sticker } from './stickerLogic';
import { supabase } from './supabase';
import { newClientId } from './chatLogic';
import { bucket } from './chatMedia';

const remove = (uri: string) => FS.deleteAsync(uri, { idempotent: true }).catch(() => {});
export async function photoSource(uri: string) {
  const img = await manipulateAsync(uri, [{ resize: { width: 384 } }], { format: SaveFormat.PNG, base64: true });
  await remove(img.uri);
  if (!img.base64 || img.height > 1600) throw Error('Elige una foto menos alargada.');
  return img.base64;
}
export async function chatSource(path: string) {
  const { data } = await supabase.storage.from(bucket).createSignedUrl(path, 60);
  if (!data) throw Error('No se pudo abrir la foto.');
  const uri = FS.cacheDirectory + 'source-' + newClientId() + '.jpg';
  try {
    const result = await FS.downloadAsync(data.signedUrl, uri);
    if (result.status !== 200) throw Error('No se pudo descargar la foto.');
    return await photoSource(uri);
  } finally {
    await remove(uri);
  }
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
// Caché de stickers en archivos dentro de la app. Antes cada sticker se descargaba
// y se convertía a base64 en JavaScript (bloqueaba la app) en cada visita al chat.
// Ahora se baja una sola vez a un archivo y se muestra desde el disco. Nunca se
// guardan enlaces firmados, solo la imagen.
const ready = new Map<string, string>();
const stickerDir = () => FS.cacheDirectory + 'stickers/';
const stickerFile = (path: string) => stickerDir() + path.replace(/[^a-zA-Z0-9.-]/g, '_');

/** Archivo ya disponible (sin esperar), para pintar sin parpadeo */
export function cachedSticker(path: string): string | undefined {
  return ready.get(path);
}

export async function forgetSticker(path: string) {
  ready.delete(path);
  await remove(stickerFile(path));
}

export function imageCache() {
  const pending = new Map<string, Promise<string>>();
  return (path: string): Promise<string> => {
    const hit = ready.get(path);
    if (hit) return Promise.resolve(hit);
    const prev = pending.get(path);
    if (prev) return prev;
    const load = async () => {
      const file = stickerFile(path);
      if (!(await FS.getInfoAsync(file)).exists) {
        await FS.makeDirectoryAsync(stickerDir(), { intermediates: true }).catch(() => {});
        const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 90);
        if (error || !data) throw Error();
        const part = file + '.part';
        const res = await FS.downloadAsync(data.signedUrl, part);
        const info = await FS.getInfoAsync(part);
        if (res.status !== 200 || !info.exists || info.size > 800000) {
          await remove(part);
          throw Error();
        }
        await FS.moveAsync({ from: part, to: file });
      }
      ready.set(path, file);
      return file;
    };
    const request = load().finally(() => pending.delete(path));
    pending.set(path, request);
    return request;
  };
}
