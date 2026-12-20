/**
 * Privacidad de las notificaciones (reglas puras, sin módulos nativos).
 * La elige quien RECIBE y se guarda en su perfil (profiles.notification_privacy),
 * para que tanto el servidor (chat) como la app de la pareja (resto de avisos) la respeten.
 */
export type NotificationPrivacy = 'full' | 'sender' | 'generic';

export const NOTIFICATION_PRIVACY_OPTIONS: { value: NotificationPrivacy; label: string; example: string }[] = [
  { value: 'full', label: 'Mostrar remitente y contenido', example: '📸 Ana te mandó una foto · “Mira esto”' },
  { value: 'sender', label: 'Mostrar únicamente el remitente', example: 'Ana · Tienes una nueva notificación' },
  { value: 'generic', label: 'Solo "Tienes una nueva notificación"', example: 'Nosotros · Tienes una nueva notificación' },
];

export const GENERIC_TITLE = 'Nosotros';
export const GENERIC_BODY = 'Tienes una nueva notificación';

export function parseNotificationPrivacy(v: unknown): NotificationPrivacy | null {
  return v === 'full' || v === 'sender' || v === 'generic' ? v : null;
}

/**
 * Qué nivel aplicar: lo que eligió la persona; si nunca eligió, "full"
 * (salvo que tenga el bloqueo activo, donde por defecto se usa "generic").
 */
export function effectivePrivacy(chosen: NotificationPrivacy | null | undefined, lockEnabled = false): NotificationPrivacy {
  return chosen ?? (lockEnabled ? 'generic' : 'full');
}

/** Título y texto que se pueden mostrar según la privacidad elegida */
export function redactNotification(
  content: { title: string; body: string },
  privacy: NotificationPrivacy | null | undefined,
  senderName: string,
): { title: string; body: string } {
  switch (privacy) {
    case 'generic':
      return { title: GENERIC_TITLE, body: GENERIC_BODY };
    case 'sender':
      return { title: senderName || GENERIC_TITLE, body: GENERIC_BODY };
    default:
      return content;
  }
}
