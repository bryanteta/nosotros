import {
  GoogleSignin,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import type { User } from '@supabase/supabase-js';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { googleAuthConfig } from '../config/firebaseConfig';
import { type Unsubscribe, deleteMyAccount, savePushToken, subscribeUser } from '../services/db';
import { copyLegacyProfile, signInLegacy, signOutLegacy } from '../services/legacy';
import { clearLocalChat } from '../services/localData';
import { savedUser, supabase } from '../services/supabase';
import { friendly } from '../utils/errors';
import { registerForPushNotifications, registerIfAlreadyAllowed } from '../services/notifications';
import type { UserDoc } from '../types';

// Inicio de sesión nativo de Google (sin navegador). El idToken se emite para el
// cliente web, que Supabase (y Firebase, para la copia de seguridad) reconocen.
GoogleSignin.configure({
  webClientId: googleAuthConfig.webClientId,
  iosClientId: googleAuthConfig.iosClientId,
});

interface AuthContextValue {
  authUser: User | null;
  userDoc: UserDoc | null;
  initializing: boolean;
  signingIn: boolean;
  googleReady: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  /** Pide permiso y registra este teléfono para recibir push. Lanza un error con el motivo si falla. */
  enableNotifications: () => Promise<void>;
  /** Borra la cuenta (y la pareja con sus datos compartidos). */
  deleteAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [userDoc, setUserDoc] = useState<UserDoc | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);


  // Sesión de Supabase + perfil en tiempo real
  useEffect(() => {
    let unsubDoc: Unsubscribe | null = null;
    let currentId: string | null | undefined; // undefined = aún no se sabe

    const apply = (user: User | null) => {
      if ((user?.id ?? null) === currentId) {
        setAuthUser(user);
        return;
      }
      currentId = user?.id ?? null;
      unsubDoc?.();
      unsubDoc = null;
      setAuthUser(user);
      if (!user) {
        setUserDoc(null);
        setInitializing(false);
        return;
      }
      unsubDoc = subscribeUser(
        user.id,
        (doc) => {
          setUserDoc(doc);
          setInitializing(false);
        },
        (e) => {
          setAuthError(`No pudimos cargar tu perfil. ${friendly(e)}`);
          setInitializing(false);
        },
      );
      void copyLegacyProfile(user.id);
      // Sin ventana de permiso al arrancar: solo se registra si ya lo dio antes.
      registerIfAlreadyAllowed()
        .then((token) => (token ? savePushToken(user.id, token) : undefined))
        .catch((e: Error) => console.warn('[Nosotros] push:', e.message));
    };

    supabase.auth
      .getSession()
      .then(async ({ data }) => apply(data.session?.user ?? (await savedUser())))
      .catch(async () => apply(await savedUser()));
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      // Fuera del callback: Supabase recomienda no llamar a la API dentro de él
      setTimeout(async () => {
        // Un arranque sin red llega como "sin sesión"; cerrar sesión de verdad sí borra la guardada
        apply(session?.user ?? (event === 'SIGNED_OUT' ? null : await savedUser()));
      }, 0);
    });
    return () => {
      sub.subscription.unsubscribe();
      unsubDoc?.();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      const response = await GoogleSignin.signIn();
      if (!isSuccessResponse(response)) return; // canceló la ventana de Google
      const idToken = response.data.idToken;
      if (!idToken) throw new Error('Google no devolvió un token válido.');
      const { error } = await supabase.auth.signInWithIdToken({ provider: 'google', token: idToken });
      if (error) throw new Error(error.message);
      signInLegacy(idToken);
    } catch (e) {
      if (isErrorWithCode(e)) {
        if (e.code === statusCodes.SIGN_IN_CANCELLED) return;
        if (e.code === statusCodes.IN_PROGRESS) return;
        if (e.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
          setAuthError('Tu teléfono necesita Google Play Services actualizado.');
          return;
        }
        setAuthError(`No pudimos iniciar sesión con Google (código ${e.code}).`);
        return;
      }
      setAuthError(`No pudimos iniciar sesión. ${friendly(e)}`);
    } finally {
      setSigningIn(false);
    }
  }, []);

  const enableNotifications = useCallback(async () => {
    const uid = (await supabase.auth.getUser()).data.user?.id;
    if (!uid) return;
    const token = await registerForPushNotifications();
    if (!token) throw new Error('No se concedió el permiso de notificaciones.');
    await savePushToken(uid, token);
  }, []);

  const deleteAccount = useCallback(async () => {
    await deleteMyAccount();
    await clearLocalChat();
    await GoogleSignin.signOut().catch(() => undefined);
    await supabase.auth.signOut().catch(() => undefined);
    await signOutLegacy();
  }, []);

  const signOutUser = useCallback(async () => {
    const uid = (await supabase.auth.getSession()).data.session?.user.id;
    if (uid) {
      // Este dispositivo deja de recibir notificaciones de la pareja
      await savePushToken(uid, '').catch(() => undefined);
    }
    await clearLocalChat();
    await GoogleSignin.signOut().catch(() => undefined);
    await supabase.auth.signOut();
    await signOutLegacy();
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      authUser,
      userDoc,
      initializing,
      signingIn,
      googleReady: true,
      authError,
      signInWithGoogle,
      signOutUser,
      enableNotifications,
      deleteAccount,
    }),
    [authUser, userDoc, initializing, signingIn, authError, signInWithGoogle, signOutUser, enableNotifications, deleteAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}
