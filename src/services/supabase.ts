import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type User } from '@supabase/supabase-js';
import { AppState } from 'react-native';
import { SUPABASE } from '../config/supabase';
import { timedFetch } from './timedFetch';

export const supabase = createClient(SUPABASE.url, SUPABASE.publishableKey, {
  global: { fetch: timedFetch((...args) => fetch(...args)) },
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

/**
 * Usuario de la sesión guardada. Sin internet y con el token vencido, getSession() responde "sin
 * sesión" aunque siga siendo válida: sin esto la app mostraba la pantalla de iniciar sesión.
 */
export async function savedUser(): Promise<User | null> {
  try {
    const key = (supabase.auth as unknown as { storageKey: string }).storageKey;
    const raw = JSON.parse((await AsyncStorage.getItem(key)) ?? 'null');
    return raw?.refresh_token && raw.user?.id ? raw.user : null;
  } catch {
    return null;
  }
}

// En el teléfono la sesión solo se renueva con la app al frente
AppState.addEventListener('change', (state) => {
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});
