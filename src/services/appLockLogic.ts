/**
 * Reglas puras del bloqueo de la app (sin módulos nativos, para poder probarlas).
 */

/** Segundos tras los que se bloquea la app al volver de segundo plano */
export type LockTimeout = 0 | 30 | 60 | 300 | 900;

export interface LockSettings {
  enabled: boolean;
  timeout: LockTimeout;
}

export const DEFAULT_LOCK_SETTINGS: LockSettings = { enabled: false, timeout: 0 };

export const LOCK_TIMEOUT_OPTIONS: { value: LockTimeout; label: string }[] = [
  { value: 0, label: 'Inmediatamente' },
  { value: 30, label: 'Después de 30 segundos' },
  { value: 60, label: 'Después de 1 minuto' },
  { value: 300, label: 'Después de 5 minutos' },
  { value: 900, label: 'Después de 15 minutos' },
];

const VALID_TIMEOUTS = new Set<number>(LOCK_TIMEOUT_OPTIONS.map((o) => o.value));

/** Lee lo guardado sin confiar en su forma: cualquier cosa rara vuelve al valor por defecto */
export function parseLockSettings(raw: string | null | undefined): LockSettings {
  if (!raw) return DEFAULT_LOCK_SETTINGS;
  try {
    const v = JSON.parse(raw) as Partial<LockSettings>;
    return {
      enabled: v.enabled === true,
      timeout: typeof v.timeout === 'number' && VALID_TIMEOUTS.has(v.timeout) ? (v.timeout as LockTimeout) : 0,
    };
  } catch {
    return DEFAULT_LOCK_SETTINGS;
  }
}

/**
 * ¿Hay que bloquear al volver al primer plano?
 * Si el reloj del teléfono se atrasó mientras tanto, se bloquea por seguridad.
 */
export function shouldLockOnResume(settings: LockSettings, backgroundAt: number | null, now: number): boolean {
  if (!settings.enabled || backgroundAt === null) return false;
  const elapsed = now - backgroundAt;
  if (elapsed < 0) return true;
  return elapsed >= settings.timeout * 1000;
}

/** Valores de expo-local-authentication, copiados para no cargar el módulo nativo aquí */
export const AUTH_TYPE = { FINGERPRINT: 1, FACIAL_RECOGNITION: 2, IRIS: 3 } as const;
export const SECURITY_LEVEL = { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 } as const;

export type LockIcon = 'finger-print' | 'scan' | 'eye' | 'keypad';

export interface LockCapability {
  /** Hay huella, rostro, iris o al menos PIN/patrón/contraseña del teléfono */
  available: boolean;
  /** Métodos que ofrece el teléfono, en español */
  methods: string[];
  /** Nombre corto del método principal, p. ej. "Face ID" o "huella digital" */
  primary: string;
  icon: LockIcon;
}

export function describeCapability(input: {
  platform: 'ios' | 'android' | string;
  hasHardware: boolean;
  enrolled: boolean;
  types: number[];
  level: number;
}): LockCapability {
  const ios = input.platform === 'ios';
  const bio = input.hasHardware && input.enrolled;
  const methods: string[] = [];
  let icon: LockIcon = 'keypad';
  let primary = 'código del teléfono';

  if (bio && input.types.includes(AUTH_TYPE.FACIAL_RECOGNITION)) {
    methods.push(ios ? 'Face ID' : 'Reconocimiento facial');
  }
  if (bio && input.types.includes(AUTH_TYPE.FINGERPRINT)) {
    methods.push(ios ? 'Touch ID' : 'Huella digital');
  }
  if (bio && input.types.includes(AUTH_TYPE.IRIS)) methods.push('Iris');

  // El método principal: el que el teléfono suele pedir primero
  if (methods.length) {
    if (input.types.includes(AUTH_TYPE.FINGERPRINT) && !ios) {
      primary = 'huella digital';
      icon = 'finger-print';
    } else if (input.types.includes(AUTH_TYPE.FACIAL_RECOGNITION)) {
      primary = ios ? 'Face ID' : 'reconocimiento facial';
      icon = 'scan';
    } else if (input.types.includes(AUTH_TYPE.FINGERPRINT)) {
      primary = ios ? 'Touch ID' : 'huella digital';
      icon = 'finger-print';
    } else {
      primary = 'iris';
      icon = 'eye';
    }
  }

  const hasSecret = input.level >= SECURITY_LEVEL.SECRET;
  if (hasSecret) methods.push(ios ? 'Código del iPhone' : 'PIN, patrón o contraseña del teléfono');

  return { available: methods.length > 0, methods, primary, icon };
}

/** Mensaje en español para los errores de expo-local-authentication */
export function authErrorMessage(error: string | undefined): string | null {
  switch (error) {
    case undefined:
    case 'user_cancel':
    case 'system_cancel':
    case 'app_cancel':
      return null;
    case 'lockout':
      return 'Demasiados intentos. Usa el PIN, patrón o contraseña de tu teléfono.';
    case 'not_enrolled':
    case 'passcode_not_set':
      return 'Tu teléfono no tiene huella, rostro ni código configurados.';
    case 'not_available':
      return 'La autenticación no está disponible en este momento.';
    case 'timeout':
      return 'Se acabó el tiempo. Inténtalo de nuevo.';
    default:
      return 'No se pudo verificar que eres tú. Inténtalo de nuevo.';
  }
}

// ─── Privacidad visual (por dispositivo) ────────────────────────────────────

/** Dónde se protegen las capturas y grabaciones de pantalla */
export type CaptureProtection = 'allow' | 'chat' | 'photos' | 'all';

export interface PrivacySettings {
  /** Tapar el contenido en la vista de apps recientes */
  hideInRecents: boolean;
  capture: CaptureProtection;
}

export const DEFAULT_PRIVACY_SETTINGS: PrivacySettings = { hideInRecents: true, capture: 'allow' };

export const CAPTURE_OPTIONS: { value: CaptureProtection; label: string }[] = [
  { value: 'allow', label: 'Permitir capturas' },
  { value: 'chat', label: 'Bloquear capturas en el chat' },
  { value: 'photos', label: 'Bloquear capturas en fotografías' },
  { value: 'all', label: 'Bloquear capturas en toda la aplicación' },
];

export function parsePrivacySettings(raw: string | null | undefined): PrivacySettings {
  if (!raw) return DEFAULT_PRIVACY_SETTINGS;
  try {
    const v = JSON.parse(raw) as Partial<PrivacySettings>;
    const capture = CAPTURE_OPTIONS.some((o) => o.value === v.capture) ? (v.capture as CaptureProtection) : 'allow';
    return { hideInRecents: v.hideInRecents !== false, capture };
  } catch {
    return DEFAULT_PRIVACY_SETTINGS;
  }
}

/** ¿Hay que bloquear capturas en esta parte de la app? */
export function captureBlockedIn(capture: CaptureProtection, area: 'chat' | 'photos'): boolean {
  return capture === 'all' || capture === area;
}

/** Valor guardado en el servidor → opción válida (null si no hay o no se reconoce) */
export function parseCaptureProtection(value: unknown): CaptureProtection | null {
  return CAPTURE_OPTIONS.some((o) => o.value === value) ? (value as CaptureProtection) : null;
}

/**
 * Protección compartida: basta con que una de las dos personas bloquee una zona
 * para que quede bloqueada en ambos teléfonos.
 */
export function sharedCaptureBlocked(
  levels: (CaptureProtection | null | undefined)[],
  area: 'chat' | 'photos' | 'all',
): boolean {
  return levels.some((l) => !!l && (area === 'all' ? l === 'all' : captureBlockedIn(l, area)));
}

/** Texto para explicar lo que la pareja tiene bloqueado (null si no bloquea nada) */
export function partnerCaptureLabel(level: CaptureProtection | null | undefined): string | null {
  if (level === 'all') return 'toda la aplicación';
  if (level === 'chat') return 'el chat';
  if (level === 'photos') return 'las fotografías';
  return null;
}
