import { requireOptionalNativeModule } from 'expo-modules-core';

interface NosotrosAlarmNative {
  start(title: string, body: string): boolean;
  stop(): void;
  isRinging(): boolean;
}

// Opcional: si el APK instalado es viejo (sin este módulo), la app sigue funcionando
const Native = requireOptionalNativeModule<NosotrosAlarmNative>('NosotrosAlarm');

/** true si este APK puede sonar como despertador. */
export const alarmAvailable = !!Native;

/** Suena como despertador (canal de alarma, aunque el teléfono esté en silencio). */
export function startAlarm(title: string, body: string): boolean {
  try {
    return Native?.start(title, body) ?? false;
  } catch {
    return false;
  }
}

export function stopAlarm(): void {
  try {
    Native?.stop();
  } catch {
    // sin módulo nativo: nada que parar
  }
}
