import type * as ImagePickerT from 'expo-image-picker';
import type * as MediaLibraryT from 'expo-media-library';

/**
 * Galería y carrete usan módulos nativos que solo trae el APK nuevo. Se cargan
 * con cuidado para que la actualización directa (sin APK) no rompa la app en
 * teléfonos con el APK anterior: ahí simplemente no aparecen esos botones.
 */
function load<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}

export const ImagePicker: typeof ImagePickerT | null = load(() => require('expo-image-picker'));
export const MediaLibrary: typeof MediaLibraryT | null = load(() => require('expo-media-library'));
