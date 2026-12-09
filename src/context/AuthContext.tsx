import {
  GoogleSignin,
  isErrorWithCode,
  isSuccessResponse,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import * as Notifications from 'expo-notifications';
import {
  GoogleAuthProvider,
  type User,
  onAuthStateChanged,
  reauthenticateWithCredential,
  signInWithCredential,
  signOut,
} from 'firebase/auth';
import type { Unsubscribe } from 'firebase/firestore';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { googleAuthConfig } from '../config/firebaseConfig';
import { auth, deleteMyAccount, ensureUserDoc, savePushToken, subscribeUser } from '../services/firebase';
import { registerForPushNotifications, registerIfAlreadyAllowed } from '../services/notifications';
import type { UserDoc } from '../types';

// Inicio de sesión nativo de Google (sin navegador). El idToken se emite para el
// cliente web, que es el que Firebase Auth reconoce.
GoogleSignin.configure({
  webClientId: googleAuthConfig.webClientId,
  iosClientId: googleAuthConfig.iosClientId,
});

interface AuthContextValue {
  firebaseUser: User | null;
  userDoc: UserDoc | null;
  initializing: boolean;
  signingIn: boolean;
  googleReady: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  /** Pide permiso y registra este teléfono para recibir push. Lanza un error con el motivo si falla. */
  enableNotifications: () => Promise<void>;
  /** Borra perfil y cuenta (hay que estar desvinculado). Vuelve a pedir Google si hace falta. */
  deleteAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userDoc, setUserDoc] = useState<UserDoc | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);


  // Sesión de Firebase + documento del usuario en tiempo real
  useEffect(() => {
    let unsubDoc: Unsubscribe | null = null;
    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      unsubDoc?.();
      unsubDoc = null;
      setFirebaseUser(user);
      if (!user) {
        setUserDoc(null);
        setInitializing(false);
        return;
      }
      try {
        await ensureUserDoc(user);
      } catch (e) {
        setAuthError(`No pudimos preparar tu perfil: ${(e as Error).message}`);
      }
      unsubDoc = subscribeUser(
        user.uid,
        (doc) => {
          setUserDoc(doc);
          setInitializing(false);
        },
        () => setInitializing(false),
      );
      // Sin ventana de permiso al arrancar: solo se registra si ya lo dio antes.
      // El permiso se pide en contexto (aviso en Inicio / Ajustes).
      registerIfAlreadyAllowed()
        .then((token) => (token ? savePushToken(user.uid, token) : undefined))
        .catch((e: Error) => console.warn('[Nosotros] push:', e.message));
    });
    return () => {
      unsubAuth();
      unsubDoc?.();
    };
  }, []);

  // Si el sistema cambia el token de push, se vuelve a guardar
  useEffect(() => {
    const sub = Notifications.addPushTokenListener(() => {
      const uid = auth.currentUser?.uid;
      if (!uid) return;
      registerIfAlreadyAllowed()
        .then((token) => (token ? savePushToken(uid, token) : undefined))
        .catch(() => undefined);
    });
    return () => sub.remove();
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
      await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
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
      setAuthError(`No pudimos iniciar sesión: ${(e as Error).message}`);
    } finally {
      setSigningIn(false);
    }
  }, []);

  const enableNotifications = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const token = await registerForPushNotifications();
    if (!token) throw new Error('No se concedió el permiso de notificaciones.');
    await savePushToken(uid, token);
  }, []);

  const deleteAccount = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      await deleteMyAccount(user);
    } catch (e) {
      if ((e as { code?: string }).code !== 'auth/requires-recent-login') throw e;
      // Firebase pide un inicio de sesión reciente: se vuelve a abrir Google y se reintenta
      const response = await GoogleSignin.signIn();
      if (!isSuccessResponse(response) || !response.data.idToken) throw new Error('Cancelaste la confirmación con Google.');
      await reauthenticateWithCredential(user, GoogleAuthProvider.credential(response.data.idToken));
      await deleteMyAccount(user);
    }
    await GoogleSignin.signOut().catch(() => undefined);
  }, []);

  const signOutUser = useCallback(async () => {
    if (auth.currentUser) {
      // Este dispositivo deja de recibir notificaciones de la pareja
      await savePushToken(auth.currentUser.uid, '').catch(() => undefined);
    }
    await GoogleSignin.signOut().catch(() => undefined);
    await signOut(auth);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      firebaseUser,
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
    [firebaseUser, userDoc, initializing, signingIn, authError, signInWithGoogle, signOutUser, enableNotifications, deleteAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}
