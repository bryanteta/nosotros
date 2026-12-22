jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearProfiles, readRow, saveRow } from '../services/profileCache';

test('guarda el perfil para abrir sin conexión, sin token ni código de invitación', async () => {
  saveRow('profiles', { id: 'a', couple_id: 'p', display_name: 'Ana', push_token: 'secreto' }, 'a');
  saveRow('couples', { id: 'p', invite_code: 'ABC123', user1_id: 'a' }, 'p');
  expect(await readRow('profiles', 'a')).toEqual({ id: 'a', couple_id: 'p', display_name: 'Ana' });
  expect(await readRow('couples', 'p')).toEqual({ id: 'p', user1_id: 'a' });
});
test('al desvincularse o cerrar sesión no queda nada', async () => {
  saveRow('profiles', { id: 'a', couple_id: null }, 'a');
  expect(await readRow('profiles', 'a')).toBeNull();
  await clearProfiles();
  expect(await AsyncStorage.getAllKeys()).toEqual([]);
});
test('una copia dañada se ignora', async () => {
  await AsyncStorage.setItem('nosotros.perfil.profiles.a', '{roto');
  expect(await readRow('profiles', 'a')).toBeNull();
});
