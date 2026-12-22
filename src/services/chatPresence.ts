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

export interface HeaderInput {
  connection: 'connecting' | 'online' | 'offline';
  pending: number;
  activity: Activity | null;
  here: boolean;
  online: boolean;
  seen: number;
  now: number;
}
export type HeaderState = {
  /** Cambia solo cuando cambia el tipo de estado (así la hora no vuelve a animar) */
  key: string;
  label: string;
  tone: 'alert' | 'live' | 'quiet';
  /** Punto verde: solo con conexión propia y la pareja presente */
  dot: boolean;
};
/** Un solo estado en el encabezado. Lo primero que se cumple gana. */
export function headerState(s: HeaderInput): HeaderState {
  if (s.connection === 'offline')
    return {
      key: 'offline',
      label: s.pending ? `Sin conexión · ${s.pending} por enviar` : 'Sin conexión',
      tone: 'alert',
      dot: false,
    };
  if (s.connection === 'connecting') return { key: 'connecting', label: 'Conectando…', tone: 'quiet', dot: false };
  const dot = s.here || s.online;
  if (s.activity) return { key: s.activity, label: actions[s.activity], tone: 'live', dot: true };
  if (s.here) return { key: 'here', label: 'Aquí contigo', tone: 'live', dot };
  if (s.online) return { key: 'online', label: 'En línea', tone: 'live', dot };
  if (s.pending) return { key: 'pending', label: 'Enviando…', tone: 'quiet', dot };
  const seen = lastSeenLabel(s.seen, s.now);
  return seen
    ? { key: 'seen', label: seen, tone: 'quiet', dot }
    : { key: 'private', label: 'Chat privado', tone: 'quiet', dot };
}
