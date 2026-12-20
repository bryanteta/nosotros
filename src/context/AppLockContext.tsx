import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, type AppStateStatus, Modal, View } from 'react-native';
import { LockScreen } from '../components/LockScreen';
import {
  authenticate,
  getLockCapability,
  loadLockSettings,
  saveLockSettings,
  setAppLockedFlag,
} from '../services/appLock';
import {
  DEFAULT_LOCK_SETTINGS,
  authErrorMessage,
  shouldLockOnResume,
  type LockCapability,
  type LockSettings,
  type LockTimeout,
} from '../services/appLockLogic';
import { useTheme } from './ThemeContext';

type Phase = 'loading' | 'locked' | 'unlocked';

interface AppLockValue {
  settings: LockSettings;
  locked: boolean;
  capability: LockCapability | null;
  refreshCapability: () => Promise<LockCapability>;
  /** Activa o desactiva el bloqueo; antes pide verificar que es la persona. Devuelve si se aplicó. */
  setEnabled: (enabled: boolean) => Promise<boolean>;
  setTimeoutSeconds: (timeout: LockTimeout) => Promise<void>;
}

const AppLockContext = createContext<AppLockValue | null>(null);

// Tras cerrar el diálogo del sistema llega un "volví a primer plano" que no cuenta
const AUTH_GRACE_MS = 1500;

export function AppLockProvider({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  const [phase, setPhase] = useState<Phase>('loading');
  const [settings, setSettings] = useState<LockSettings>(DEFAULT_LOCK_SETTINGS);
  const [capability, setCapability] = useState<LockCapability | null>(null);
  // La app no se monta hasta pasar el primer bloqueo: así no se ve nada privado al arrancar
  const [appMounted, setAppMounted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Cada vez que cambia, la pantalla de bloqueo abre sola el diálogo (una vez, sin bucles)
  const [promptNonce, setPromptNonce] = useState(0);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const authBusy = useRef(false);
  const ignoreUntil = useRef(0);
  const backgroundAt = useRef<number | null>(null);

  const refreshCapability = useCallback(async () => {
    const c = await getLockCapability();
    setCapability(c);
    return c;
  }, []);

  const lock = useCallback(() => {
    setAppLockedFlag(true);
    setError(null);
    setPhase('locked');
    setPromptNonce((n) => n + 1);
  }, []);

  const unlock = useCallback(() => {
    setError(null);
    setPhase('unlocked');
    setAppMounted(true);
    setAppLockedFlag(false);
  }, []);

  /** Envuelve el diálogo del sistema para que sus idas y vueltas de AppState no bloqueen de nuevo */
  const runAuth = useCallback(async (message: string) => {
    if (authBusy.current) return null;
    authBusy.current = true;
    try {
      return await authenticate(message);
    } catch {
      return { success: false as const, error: 'unknown' };
    } finally {
      authBusy.current = false;
      ignoreUntil.current = Date.now() + AUTH_GRACE_MS;
    }
  }, []);

  // ─── Arranque ──────────────────────────────────────────────────────────────
  useEffect(() => {
    let alive = true;
    (async () => {
      const [s, c] = await Promise.all([loadLockSettings(), getLockCapability().catch(() => null)]);
      if (!alive) return;
      setCapability(c);
      if (s.enabled && c && !c.available) {
        // Quitar el código del teléfono exige saberlo: sin ningún método no hay cómo verificar,
        // así que se apaga el bloqueo en lugar de dejar a la persona fuera de su app
        const off = { ...s, enabled: false };
        setSettings(off);
        saveLockSettings(off).catch(() => undefined);
        unlock();
        Alert.alert(
          'Bloqueo desactivado',
          'Tu teléfono ya no tiene huella, rostro ni código configurados, así que el bloqueo de Nosotros se apagó.',
        );
        return;
      }
      setSettings(s);
      if (s.enabled) lock();
      else unlock();
    })();
    return () => {
      alive = false;
    };
  }, [lock, unlock]);

  // ─── Segundo plano ─────────────────────────────────────────────────────────
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next: AppStateStatus) => {
      // El propio diálogo de huella/código mueve el AppState: no cuenta
      if (authBusy.current || Date.now() < ignoreUntil.current) return;
      const s = settingsRef.current;
      if (next === 'background') {
        backgroundAt.current = Date.now();
        // "Inmediatamente": se tapa ya, para que tampoco se vea en la lista de apps recientes
        if (s.enabled && s.timeout === 0 && phaseRef.current === 'unlocked') lock();
        return;
      }
      if (next === 'active') {
        const since = backgroundAt.current;
        backgroundAt.current = null;
        if (phaseRef.current === 'locked') {
          if (since !== null) setPromptNonce((n) => n + 1);
        } else if (phaseRef.current === 'unlocked' && shouldLockOnResume(s, since, Date.now())) {
          lock();
        }
      }
    });
    return () => sub.remove();
  }, [lock]);

  const tryUnlock = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await runAuth('Desbloquear Nosotros');
    setBusy(false);
    if (!r) return;
    if (r.success) unlock();
    else setError(authErrorMessage(r.error));
  }, [busy, runAuth, unlock]);

  // ─── Ajustes ───────────────────────────────────────────────────────────────
  const setEnabled = useCallback(
    async (enabled: boolean) => {
      const c = await refreshCapability();
      if (enabled && !c.available) {
        Alert.alert(
          'Configura un bloqueo en tu teléfono',
          'Para proteger Nosotros, primero agrega una huella, tu rostro o un PIN, patrón o contraseña en los ajustes del teléfono.',
        );
        return false;
      }
      const r = await runAuth(enabled ? 'Confirma para activar el bloqueo' : 'Confirma para desactivar el bloqueo');
      if (!r?.success) {
        const msg = authErrorMessage(r?.error);
        if (msg) Alert.alert('No se pudo verificar', msg);
        return false;
      }
      const next = { ...settingsRef.current, enabled };
      await saveLockSettings(next);
      setSettings(next);
      return true;
    },
    [refreshCapability, runAuth],
  );

  const setTimeoutSeconds = useCallback(async (timeout: LockTimeout) => {
    const next = { ...settingsRef.current, timeout };
    await saveLockSettings(next);
    setSettings(next);
  }, []);

  const value = useMemo<AppLockValue>(
    () => ({ settings, locked: phase !== 'unlocked', capability, refreshCapability, setEnabled, setTimeoutSeconds }),
    [settings, phase, capability, refreshCapability, setEnabled, setTimeoutSeconds],
  );

  const lockScreen = (
    <LockScreen capability={capability} busy={busy} error={error} promptNonce={promptNonce} onUnlock={tryUnlock} />
  );

  return (
    <AppLockContext.Provider value={value}>
      {appMounted ? children : null}
      {phase === 'loading' ? <View style={{ flex: 1, backgroundColor: colors.paper }} /> : null}
      {phase === 'locked' && !appMounted ? lockScreen : null}
      {/* Si la app ya estaba abierta, el bloqueo va en un Modal: queda encima de todo y
          el botón atrás no lo cierra */}
      {appMounted ? (
        <Modal
          visible={phase === 'locked'}
          animationType="none"
          statusBarTranslucent
          navigationBarTranslucent
          onRequestClose={() => undefined}
        >
          {lockScreen}
        </Modal>
      ) : null}
    </AppLockContext.Provider>
  );
}

export function useAppLock(): AppLockValue {
  const ctx = useContext(AppLockContext);
  if (!ctx) throw new Error('useAppLock debe usarse dentro de AppLockProvider');
  return ctx;
}
