import { Alert, Linking } from 'react-native';

type Answer = { granted: boolean; canAskAgain?: boolean };
const TEXT = {
  camera: ['Cámara desactivada', 'Para tomar fotos y videos, permite la cámara.'],
  mic: ['Micrófono desactivado', 'Para grabar con sonido, permite el micrófono.'],
  gallery: ['Galería desactivada', 'Para guardar en tu galería, permite el acceso a fotos.'],
} as const;

export const openSettings = () => void Linking.openSettings().catch(() => undefined);

/**
 * Pide un permiso y explica qué hacer si no se concede. Cuando Android ya no vuelve a preguntar,
 * la única salida son los ajustes del teléfono: se ofrece el botón que lleva ahí.
 */
export async function allow(what: keyof typeof TEXT, ask: () => Promise<Answer>): Promise<boolean> {
  const answer = await ask();
  if (answer.granted) return true;
  const [title, why] = TEXT[what];
  if (answer.canAskAgain === false)
    Alert.alert(title, `${why} Se activa en Ajustes → Permisos.`, [
      { text: 'Ahora no', style: 'cancel' },
      { text: 'Abrir ajustes', onPress: openSettings },
    ]);
  else Alert.alert(title, why);
  return false;
}
