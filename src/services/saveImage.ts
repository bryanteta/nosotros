import * as FileSystem from 'expo-file-system/legacy';
import { MediaLibrary } from '../utils/optionalNative';
import { allow } from '../utils/permissions';

export const canSaveToGallery = (): boolean => MediaLibrary !== null;

/** Guarda una foto (URL de Cloudinary o data URI) en el carrete del teléfono. false si no dio permiso. */
export async function saveToGallery(url: string): Promise<boolean> {
  if (!MediaLibrary) throw new Error('Instala la versión nueva de la app (APK) para guardar fotos.');
  if (!(await allow('gallery', () => MediaLibrary!.requestPermissionsAsync(true)))) return false;

  const target = `${FileSystem.cacheDirectory}nosotros-${Date.now()}.jpg`;
  if (url.startsWith('data:')) {
    await FileSystem.writeAsStringAsync(target, url.slice(url.indexOf(',') + 1), {
      encoding: FileSystem.EncodingType.Base64,
    });
  } else if (url.startsWith('file:')) {
    await FileSystem.copyAsync({ from: url, to: target });
  } else {
    // Original en JPEG, a resolución completa
    const res = await FileSystem.downloadAsync(url.replace('/upload/', '/upload/f_jpg/'), target);
    if (res.status !== 200) throw new Error('No se pudo descargar la foto.');
  }
  await MediaLibrary.saveToLibraryAsync(target);
  FileSystem.deleteAsync(target, { idempotent: true }).catch(() => undefined);
  return true;
}
