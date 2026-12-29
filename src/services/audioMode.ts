/**
 * Modo de audio de toda la app. En Android cada llamada lo reemplaza entero: grabar una nota de voz
 * le quitaba a la música el permiso de seguir con la pantalla apagada.
 */
import { setAudioModeAsync } from 'expo-audio';

let music = false;
let recording = false;
const busy = new Set<string>();
let onBusy: (busy: boolean) => void = () => undefined;

function apply(): Promise<void> {
  if (recording) return setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, interruptionMode: 'doNotMix' });
  if (!music) return setAudioModeAsync({ allowsRecording: false });
  return setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' });
}
export function setRecordingMode(on: boolean): Promise<void> {
  recording = on;
  return apply();
}
export function setMusicMode(on: boolean): Promise<void> {
  music = on;
  return apply();
}

/** Notas de voz y grabación: la música de este teléfono espera mientras duran */
export function audioBusy(who: 'voz' | 'grabar', on: boolean) {
  const before = busy.size > 0;
  if (on) busy.add(who);
  else busy.delete(who);
  if (before !== busy.size > 0) onBusy(busy.size > 0);
}
export const isAudioBusy = () => busy.size > 0;
export function watchAudioBusy(listener: (busy: boolean) => void) {
  onBusy = listener;
}
