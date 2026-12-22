/** Preferencias de "Almacenamiento y datos". Son de este teléfono, no de la cuenta. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { setCacheLimit } from './fileCache';

export type PhotoQuality = 'saver' | 'standard' | 'hd';
export type NetworkKind = 'wifi' | 'mobile' | 'unknown';
export interface MediaSettings {
  limitMb: number;
  wifi: boolean;
  mobile: boolean;
  quality: PhotoQuality;
}

export const LIMITS_MB = [75, 150, 300, 500];
export const DEFAULTS: MediaSettings = { limitMb: 150, wifi: true, mobile: true, quality: 'standard' };
export const PHOTO_PRESETS: Record<PhotoQuality, { width: number; compress: number }> = {
  saver: { width: 960, compress: 0.65 },
  standard: { width: 1280, compress: 0.78 },
  hd: { width: 2560, compress: 0.93 },
};
const KEY = 'nosotros.media.settings';

export function parseSettings(raw: string | null): MediaSettings {
  let v: Partial<MediaSettings> = {};
  try {
    v = JSON.parse(raw ?? '{}') ?? {};
  } catch {
    // se usan los valores por defecto
  }
  return {
    limitMb: LIMITS_MB.includes(v.limitMb as number) ? (v.limitMb as number) : DEFAULTS.limitMb,
    wifi: typeof v.wifi === 'boolean' ? v.wifi : DEFAULTS.wifi,
    mobile: typeof v.mobile === 'boolean' ? v.mobile : DEFAULTS.mobile,
    quality: v.quality && Object.keys(PHOTO_PRESETS).includes(v.quality) ? v.quality : DEFAULTS.quality,
  };
}

/** Si no se sabe qué red es, solo se descarga cuando ambas opciones lo permiten */
export function allowsAuto(s: MediaSettings, network: NetworkKind): boolean {
  if (network === 'wifi') return s.wifi;
  if (network === 'mobile') return s.mobile;
  return s.wifi && s.mobile;
}

let current = DEFAULTS;
const listeners = new Set<() => void>();
const publish = (next: MediaSettings) => {
  current = next;
  void setCacheLimit(next.limitMb * 1024 * 1024);
  listeners.forEach((l) => l());
};

export const settingsReady = AsyncStorage.getItem(KEY)
  .then((raw) => publish(parseSettings(raw)))
  .catch(() => undefined);
export const mediaSettings = () => current;
export function changeMediaSettings(patch: Partial<MediaSettings>) {
  publish({ ...current, ...patch });
  void AsyncStorage.setItem(KEY, JSON.stringify(current)).catch(() => undefined);
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useMediaSettings = () => useSyncExternalStore(subscribe, mediaSettings);
