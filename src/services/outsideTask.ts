/**
 * Recibe el aviso de "estoy afuera" aunque la app esté cerrada (push de solo datos)
 * y hace sonar la alarma nativa. Se importa en index.ts, antes que la app.
 */
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { startAlarm } from '../../modules/nosotros-alarm';

export const OUTSIDE_TASK = 'nosotros-outside-alarm';

interface OutsidePayload {
  kind?: string;
  title?: string;
  body?: string;
}

/** Busca { kind: 'outside', ... } dentro del payload (FCM lo anida y lo pasa como texto). */
function findPayload(value: unknown, depth = 0): OutsidePayload | null {
  if (depth > 5 || value == null) return null;
  if (typeof value === 'string') {
    if (!value.includes('outside')) return null;
    try {
      return findPayload(JSON.parse(value), depth + 1);
    } catch {
      return null;
    }
  }
  if (typeof value !== 'object') return null;
  const obj = value as Record<string, unknown>;
  if (obj.kind === 'outside') return obj as OutsidePayload;
  for (const v of Object.values(obj)) {
    const found = findPayload(v, depth + 1);
    if (found) return found;
  }
  return null;
}

TaskManager.defineTask<Notifications.NotificationTaskPayload>(OUTSIDE_TASK, async ({ data, error }) => {
  if (error || !data || 'actionIdentifier' in data) return;
  const payload = findPayload(data);
  if (!payload) return;
  startAlarm(payload.title ?? '🚪 Tu pareja está afuera', payload.body ?? 'Te está esperando en la puerta');
});

Notifications.registerTaskAsync(OUTSIDE_TASK).catch((e: Error) => console.warn('[Nosotros] tarea de alarma:', e.message));
