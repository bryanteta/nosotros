import * as Haptics from 'expo-haptics';
import { Platform, Vibration } from 'react-native';

const safe = (p: Promise<void>) => p.catch(() => undefined);
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const tapLight = () => safe(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
export const tapMedium = () => safe(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
export const tapHeavy = () => safe(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy));
/**
 * Vibración ligera de un aviso recibido. En Android usa la respuesta táctil del sistema, que
 * no vibra si la persona la desactivó en los ajustes del teléfono.
 */
export const softNotice = () =>
  safe(
    Platform.OS === 'android'
      ? Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Long_Press)
      : Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light),
  );
export const success = () => safe(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
export const warning = () => safe(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));

/** Vibración suave al recibir un toque. */
export async function receivedPoke(): Promise<void> {
  await tapMedium();
  await wait(120);
  await tapLight();
}

/** Zumbido intenso: vibración del sistema + ráfaga háptica. */
export async function strongBuzz(): Promise<void> {
  Vibration.vibrate(Platform.OS === 'android' ? [0, 600, 150, 600, 150, 600] : [0, 400, 400]);
  for (let i = 0; i < 5; i += 1) {
    await tapHeavy();
    await wait(140);
  }
}

/** "Llegué a casa": vibración larga y repetida. */
export async function arrivedAlert(): Promise<void> {
  Vibration.vibrate(Platform.OS === 'android' ? [0, 1200, 300, 1200, 300, 1200, 300, 1200] : [0, 400, 400, 400]);
  for (let i = 0; i < 8; i += 1) {
    await tapHeavy();
    await wait(180);
  }
}
