import * as Notifications from 'expo-notifications';
import { CATEGORIES } from '../constants/categories';
import type { CalendarEvent } from '../types';

const KIND = 'event_reminder';

/** Fecha y hora en que debe sonar el aviso del evento (09:00 si no tiene hora). */
export function reminderDate(event: Pick<CalendarEvent, 'date' | 'time'>): Date {
  const [y, m, d] = event.date.split('-').map(Number);
  const [hh, mm] = (event.time && /^\d{2}:\d{2}$/.test(event.time) ? event.time : '09:00').split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0);
}

let running: Promise<void> = Promise.resolve();

/**
 * Deja programados en ESTE teléfono los avisos de los próximos eventos con
 * recordatorio. Es idempotente: borra los anteriores y vuelve a programar,
 * así editar o borrar un evento (desde cualquiera de los dos teléfonos) se
 * refleja solo. No necesita servidor.
 */
export function syncReminders(events: CalendarEvent[]): Promise<void> {
  running = running
    .catch(() => undefined)
    .then(async () => {
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      await Promise.all(
        scheduled
          .filter((n) => (n.content.data as { kind?: string } | null)?.kind === KIND)
          .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
      );
      const now = Date.now();
      for (const e of events) {
        if (!e.reminder) continue;
        const when = reminderDate(e);
        if (when.getTime() <= now + 5_000) continue;
        const cat = CATEGORIES[e.category];
        await Notifications.scheduleNotificationAsync({
          content: {
            title: `📅 Hoy: ${e.title}`,
            body: e.notes || `${cat?.shortLabel ?? 'Plan'} · un plan de los dos 💕`,
            data: { kind: KIND, eventId: e.id },
            sound: 'default',
          },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when, channelId: 'default' },
        });
      }
    });
  return running;
}
