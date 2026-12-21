import type { ChatRow } from './chatLogic';

export const actions = {
  typing: 'Escribiendo…',
  reply: 'Respondiéndote…',
  recording: 'Grabando audio…',
  image: 'Enviando foto…',
  video: 'Enviando video…',
  voice: 'Enviando audio…',
};
export type Activity = keyof typeof actions;
export function parseActivity(value: unknown): Activity | null {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(actions, value)
    ? (value as Activity)
    : null;
}
export function lastSeenLabel(at: number, now = Date.now()) {
  if (!at || !Number.isFinite(at)) return '';
  const date = new Date(at);
  const today = new Date(now);
  const yesterday = new Date(now);
  yesterday.setDate(today.getDate() - 1);
  const day =
    date.toDateString() === today.toDateString()
      ? 'hoy'
      : date.toDateString() === yesterday.toDateString()
        ? 'ayer'
        : date.toLocaleDateString('es');
  if (now - at < 60000) return 'Hace un momento';
  return 'Última vez ' + day + ' · ' + date.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
}
export function visibleRead(rows: ChatRow[], uid: string) {
  let latest = 0;
  for (const r of rows) {
    if (r.kind !== 'message') continue;
    const m = r.message;
    if (m.status === 'sent' && m.senderId !== uid && !m.deletedAt) latest = Math.max(latest, m.createdAt);
  }
  return latest;
}
