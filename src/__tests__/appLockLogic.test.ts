import {
  AUTH_TYPE,
  SECURITY_LEVEL,
  authErrorMessage,
  describeCapability,
  parseLockSettings,
  shouldLockOnResume,
} from '../services/appLockLogic';

describe('parseLockSettings', () => {
  it('usa valores por defecto con datos vacíos o dañados', () => {
    expect(parseLockSettings(null)).toEqual({ enabled: false, timeout: 0 });
    expect(parseLockSettings('{no es json')).toEqual({ enabled: false, timeout: 0 });
    expect(parseLockSettings('{"enabled":"si","timeout":42}')).toEqual({ enabled: false, timeout: 0 });
  });
  it('lee lo guardado', () => {
    expect(parseLockSettings('{"enabled":true,"timeout":300}')).toEqual({ enabled: true, timeout: 300 });
  });
});

describe('shouldLockOnResume', () => {
  const now = 1_000_000;
  it('no bloquea si está desactivado o no salió a segundo plano', () => {
    expect(shouldLockOnResume({ enabled: false, timeout: 0 }, now - 5000, now)).toBe(false);
    expect(shouldLockOnResume({ enabled: true, timeout: 0 }, null, now)).toBe(false);
  });
  it('"inmediatamente" bloquea siempre al volver', () => {
    expect(shouldLockOnResume({ enabled: true, timeout: 0 }, now, now)).toBe(true);
  });
  it('respeta el tiempo elegido', () => {
    expect(shouldLockOnResume({ enabled: true, timeout: 30 }, now - 29_000, now)).toBe(false);
    expect(shouldLockOnResume({ enabled: true, timeout: 30 }, now - 30_000, now)).toBe(true);
    expect(shouldLockOnResume({ enabled: true, timeout: 900 }, now - 600_000, now)).toBe(false);
  });
  it('bloquea si el reloj del teléfono se atrasó', () => {
    expect(shouldLockOnResume({ enabled: true, timeout: 900 }, now + 60_000, now)).toBe(true);
  });
});

describe('describeCapability', () => {
  it('Android con huella y rostro', () => {
    const c = describeCapability({
      platform: 'android',
      hasHardware: true,
      enrolled: true,
      types: [AUTH_TYPE.FINGERPRINT, AUTH_TYPE.FACIAL_RECOGNITION],
      level: SECURITY_LEVEL.BIOMETRIC_STRONG,
    });
    expect(c.available).toBe(true);
    expect(c.primary).toBe('huella digital');
    expect(c.icon).toBe('finger-print');
    expect(c.methods).toEqual(['Reconocimiento facial', 'Huella digital', 'PIN, patrón o contraseña del teléfono']);
  });
  it('iPhone con Face ID', () => {
    const c = describeCapability({
      platform: 'ios',
      hasHardware: true,
      enrolled: true,
      types: [AUTH_TYPE.FACIAL_RECOGNITION],
      level: SECURITY_LEVEL.BIOMETRIC_STRONG,
    });
    expect(c.primary).toBe('Face ID');
    expect(c.methods).toEqual(['Face ID', 'Código del iPhone']);
  });
  it('iPhone con Touch ID', () => {
    const c = describeCapability({ platform: 'ios', hasHardware: true, enrolled: true, types: [AUTH_TYPE.FINGERPRINT], level: 3 });
    expect(c.primary).toBe('Touch ID');
  });
  it('solo PIN: disponible con el código del teléfono', () => {
    const c = describeCapability({
      platform: 'android',
      hasHardware: true,
      enrolled: false,
      types: [AUTH_TYPE.FINGERPRINT],
      level: SECURITY_LEVEL.SECRET,
    });
    expect(c.available).toBe(true);
    expect(c.icon).toBe('keypad');
    expect(c.methods).toEqual(['PIN, patrón o contraseña del teléfono']);
  });
  it('sin ningún bloqueo en el teléfono no está disponible', () => {
    const c = describeCapability({ platform: 'android', hasHardware: false, enrolled: false, types: [], level: SECURITY_LEVEL.NONE });
    expect(c.available).toBe(false);
  });
});

describe('authErrorMessage', () => {
  it('cancelar no muestra error', () => {
    expect(authErrorMessage('user_cancel')).toBeNull();
    expect(authErrorMessage('system_cancel')).toBeNull();
  });
  it('explica los errores en español', () => {
    expect(authErrorMessage('lockout')).toMatch(/Demasiados intentos/);
    expect(authErrorMessage('authentication_failed')).toMatch(/Inténtalo de nuevo/);
  });
});

describe('capturas compartidas por la pareja', () => {
  const { sharedCaptureBlocked, parseCaptureProtection, partnerCaptureLabel } = jest.requireActual(
    '../services/appLockLogic',
  ) as typeof import('../services/appLockLogic');

  it('bloquea en mi teléfono lo que bloqueó mi pareja', () => {
    expect(sharedCaptureBlocked(['allow', 'chat'], 'chat')).toBe(true);
    expect(sharedCaptureBlocked(['allow', 'chat'], 'photos')).toBe(false);
    expect(sharedCaptureBlocked(['photos', 'chat'], 'photos')).toBe(true);
    expect(sharedCaptureBlocked(['photos', 'chat'], 'all')).toBe(false);
  });

  it('toda la app bloquea todas las zonas', () => {
    expect(sharedCaptureBlocked(['allow', 'all'], 'chat')).toBe(true);
    expect(sharedCaptureBlocked(['all', null], 'photos')).toBe(true);
    expect(sharedCaptureBlocked(['allow', 'all'], 'all')).toBe(true);
  });

  it('sin pareja o con una versión vieja se usa solo lo mío', () => {
    expect(sharedCaptureBlocked(['allow', null], 'chat')).toBe(false);
    expect(sharedCaptureBlocked(['chat', undefined], 'chat')).toBe(true);
  });

  it('solo acepta valores válidos del servidor', () => {
    expect(parseCaptureProtection('all')).toBe('all');
    expect(parseCaptureProtection('todo')).toBeNull();
    expect(parseCaptureProtection(null)).toBeNull();
    expect(partnerCaptureLabel('allow')).toBeNull();
    expect(partnerCaptureLabel('chat')).toBe('el chat');
  });
});
