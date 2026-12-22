/**
 * Mi perfil, el de mi pareja y el vínculo, guardados en el teléfono para poder abrir la app (y leer
 * el chat guardado) sin conexión. Sin tokens de notificaciones. Se borra al cerrar sesión.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const PREFIX = 'nosotros.perfil.';
type Row = Record<string, unknown>;

export async function readRow(kind: 'profiles' | 'couples', id: string): Promise<Row | null> {
  try {
    const row = JSON.parse((await AsyncStorage.getItem(PREFIX + kind + '.' + id)) ?? 'null');
    return row && row.id === id ? row : null;
  } catch {
    return null;
  }
}

export function saveRow(kind: 'profiles' | 'couples', row: Row | null, id: string) {
  const key = PREFIX + kind + '.' + id;
  // Sin pareja no se guarda nada: al abrir sin red no debe parecer que sigue vinculado, ni al revés
  if (!row || (kind === 'profiles' && !row.couple_id)) return void AsyncStorage.removeItem(key).catch(() => undefined);
  const { push_token: _token, invite_code: _code, ...rest } = row;
  void AsyncStorage.setItem(key, JSON.stringify(rest)).catch(() => undefined);
}

export async function clearProfiles(): Promise<void> {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(PREFIX));
    if (keys.length) await AsyncStorage.multiRemove(keys);
  } catch {
    // nada que limpiar
  }
}
