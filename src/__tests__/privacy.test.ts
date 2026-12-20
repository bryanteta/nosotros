import { captureBlockedIn, parsePrivacySettings } from '../services/appLockLogic';
import { effectivePrivacy, parseNotificationPrivacy, redactNotification } from '../services/notificationPrivacy';

describe('privacidad visual', () => {
  it('por defecto oculta en recientes y permite capturas', () => {
    expect(parsePrivacySettings(null)).toEqual({ hideInRecents: true, capture: 'allow' });
    expect(parsePrivacySettings('basura')).toEqual({ hideInRecents: true, capture: 'allow' });
  });
  it('lee lo guardado y descarta valores desconocidos', () => {
    expect(parsePrivacySettings('{"hideInRecents":false,"capture":"photos"}')).toEqual({ hideInRecents: false, capture: 'photos' });
    expect(parsePrivacySettings('{"capture":"todo"}')).toEqual({ hideInRecents: true, capture: 'allow' });
  });
  it('decide dónde bloquear capturas', () => {
    expect(captureBlockedIn('allow', 'chat')).toBe(false);
    expect(captureBlockedIn('chat', 'chat')).toBe(true);
    expect(captureBlockedIn('chat', 'photos')).toBe(false);
    expect(captureBlockedIn('photos', 'photos')).toBe(true);
    expect(captureBlockedIn('all', 'chat')).toBe(true);
    expect(captureBlockedIn('all', 'photos')).toBe(true);
  });
});

describe('privacidad de notificaciones', () => {
  const content = { title: '📸 Ana te mandó una foto', body: '“En la playa”' };
  it('completa: sin cambios', () => {
    expect(redactNotification(content, 'full', 'Ana')).toEqual(content);
    expect(redactNotification(content, null, 'Ana')).toEqual(content);
  });
  it('solo remitente: nombre sin contenido', () => {
    expect(redactNotification(content, 'sender', 'Ana')).toEqual({ title: 'Ana', body: 'Tienes una nueva notificación' });
  });
  it('genérica: nada identificable', () => {
    expect(redactNotification(content, 'generic', 'Ana')).toEqual({ title: 'Nosotros', body: 'Tienes una nueva notificación' });
  });
  it('con bloqueo y sin elección, por defecto es discreta', () => {
    expect(effectivePrivacy(null, true)).toBe('generic');
    expect(effectivePrivacy(null, false)).toBe('full');
    expect(effectivePrivacy('sender', true)).toBe('sender');
  });
  it('valida lo que viene del servidor', () => {
    expect(parseNotificationPrivacy('generic')).toBe('generic');
    expect(parseNotificationPrivacy('otra')).toBeNull();
    expect(parseNotificationPrivacy(undefined)).toBeNull();
  });
});
