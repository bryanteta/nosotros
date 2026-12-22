/** Preferencias de las notas de voz y cuáles ya escuché. Se quedan en este teléfono. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

export const RATES = [1, 1.5, 2] as const;
export type Rate = (typeof RATES)[number];
export interface VoiceSettings {
  rate: Rate;
  /** Reproducir seguidos los audios consecutivos */
  auto: boolean;
  /** Los audios anteriores a esta fecha no se marcan como nuevos: no se sabe si se escucharon */
  since: number;
  heard: string[];
}
const KEY = 'nosotros.voice';
const KEEP = 400;

export function parseVoice(raw: string | null, now: number): VoiceSettings {
  let v: Partial<VoiceSettings> = {};
  try {
    v = JSON.parse(raw ?? '{}') ?? {};
  } catch {
    // se usan los valores por defecto
  }
  return {
    rate: RATES.includes(v.rate as Rate) ? (v.rate as Rate) : 1,
    auto: v.auto === true,
    since: typeof v.since === 'number' && Number.isFinite(v.since) ? v.since : now,
    heard: Array.isArray(v.heard) ? v.heard.filter((x) => typeof x === 'string').slice(-KEEP) : [],
  };
}

let current: VoiceSettings = { rate: 1, auto: false, since: Infinity, heard: [] };
const listeners = new Set<() => void>();
const publish = (next: VoiceSettings) => {
  current = next;
  listeners.forEach((l) => l());
};
const save = () => void AsyncStorage.setItem(KEY, JSON.stringify(current)).catch(() => undefined);

export const voiceReady = AsyncStorage.getItem(KEY)
  .then((raw) => {
    publish(parseVoice(raw, Date.now()));
    if (!raw) save();
  })
  .catch(() => undefined);

export const voiceSettings = () => current;
export function changeVoice(patch: Partial<Pick<VoiceSettings, 'rate' | 'auto'>>) {
  publish({ ...current, ...patch });
  save();
}
export function markHeard(id: string) {
  if (current.heard.includes(id)) return;
  publish({ ...current, heard: [...current.heard, id].slice(-KEEP) });
  save();
}
export const isNew = (id: string, createdAt: number) => createdAt >= current.since && !current.heard.includes(id);

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useVoiceSettings = () => useSyncExternalStore(subscribe, voiceSettings);
export const useIsNew = (id: string, createdAt: number) => useSyncExternalStore(subscribe, () => isNew(id, createdAt));
