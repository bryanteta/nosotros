import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import {
  describeCapability,
  parseLockSettings,
  parsePrivacySettings,
  type LockCapability,
  type LockSettings,
  type PrivacySettings,
} from './appLockLogic';

/**
 * Bloqueo local de la app. Solo se guarda la preferencia (activado + tiempo) en el
 * almacén seguro de ESTE teléfono; la huella o el rostro nunca salen del sistema
 * operativo: la app solo recibe "sí era la persona" o "no".
 */
const STORAGE_KEY = 'nosotros_app_lock_v1';
// Solo en este dispositivo: no se copia a iCloud ni a otros teléfonos
const STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export async function loadLockSettings(): Promise<LockSettings> {
  try {
    return parseLockSettings(await SecureStore.getItemAsync(STORAGE_KEY, STORE_OPTIONS));
  } catch {
    return parseLockSettings(null);
  }
}

export async function saveLockSettings(settings: LockSettings): Promise<void> {
  await SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(settings), STORE_OPTIONS);
}

const PRIVACY_KEY = 'nosotros_privacy_v1';

export async function loadPrivacySettings(): Promise<PrivacySettings> {
  try {
    return parsePrivacySettings(await SecureStore.getItemAsync(PRIVACY_KEY, STORE_OPTIONS));
  } catch {
    return parsePrivacySettings(null);
  }
}

export async function savePrivacySettings(settings: PrivacySettings): Promise<void> {
  await SecureStore.setItemAsync(PRIVACY_KEY, JSON.stringify(settings), STORE_OPTIONS);
}

export async function getLockCapability(): Promise<LockCapability> {
  const [hasHardware, enrolled, types, level] = await Promise.all([
    LocalAuthentication.hasHardwareAsync().catch(() => false),
    LocalAuthentication.isEnrolledAsync().catch(() => false),
    LocalAuthentication.supportedAuthenticationTypesAsync().catch(() => [] as number[]),
    LocalAuthentication.getEnrolledLevelAsync().catch(() => 0),
  ]);
  return describeCapability({ platform: Platform.OS, hasHardware, enrolled, types: types as number[], level });
}

/** Pide huella/rostro; si falla o no hay, el sistema ofrece el PIN, patrón o código del teléfono */
export function authenticate(promptMessage: string) {
  return LocalAuthentication.authenticateAsync({
    promptMessage,
    cancelLabel: 'Cancelar',
    fallbackLabel: 'Usar código',
    disableDeviceFallback: false,
  });
}

// ─── Estado compartido con partes de la app fuera de React (navegación por notificaciones) ──
let locked = false;
const unlockListeners = new Set<() => void>();

export function isAppLocked(): boolean {
  return locked;
}

export function setAppLockedFlag(value: boolean) {
  const wasLocked = locked;
  locked = value;
  if (wasLocked && !value) unlockListeners.forEach((cb) => cb());
}

/** Avisa cuando la app se desbloquea (para abrir lo que una notificación pidió) */
export function onAppUnlocked(cb: () => void): () => void {
  unlockListeners.add(cb);
  return () => unlockListeners.delete(cb);
}
