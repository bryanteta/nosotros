/**
 * Lógica pura del chat (sin React ni red), para poder probarla con Jest.
 */
import type {
  ChatDisplayStatus,
  ChatMessage,
  ChatOutboxItem,
  ChatReadState,
} from '../types/chat';
import { CHAT_EDIT_WINDOW_MS, CHAT_MAX_LENGTH } from '../types/chat';

/** Id único generado en el teléfono (sirve para no duplicar al reintentar). */
export function newClientId(): string {
  const rnd = () => Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0');
  return `${Date.now().toString(36)}-${rnd()}${rnd()}${rnd()}`;
}

/** Valida y normaliza el texto antes de enviarlo. Devuelve el error en español o null. */
export function validateBody(raw: string): { body: string; error: string | null } {
  const body = raw.trim();
  if (!body) return { body, error: 'Escribe algo antes de enviar.' };
  if (body.length > CHAT_MAX_LENGTH) return { body, error: `Máximo ${CHAT_MAX_LENGTH.toLocaleString('es')} caracteres.` };
  return { body, error: null };
}

export function outboxToMessage(o: ChatOutboxItem, sending: boolean): ChatMessage {
  return {
    id: `local:${o.clientId}`,
    clientId: o.clientId,
    coupleId: o.coupleId,
    senderId: o.senderId,
    sticker: o.sticker,
    type: o.media?.type ?? 'text',
    ...(o.media && { media: o.media }),
    body: o.body,
    replyToId: o.replyToId,
    createdAt: o.createdAt,
    editedAt: null,
    deletedAt: null,
    status: o.failed ? 'failed' : sending ? 'sending' : 'pending',
    error: o.error,
  };
}

/** Orden del chat: más nuevo primero (la lista va invertida). */
export function compareDesc(a: ChatMessage, b: ChatMessage): number {
  if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/**
 * Une mensajes del servidor con los que ya teníamos, sin duplicados:
 * - mismo id → gana la versión más reciente (updated/edited/deleted)
 * - un mensaje local se reemplaza cuando llega el del servidor con el mismo clientId
 */
export function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  if (!incoming.length) return current;
  const byId = new Map<string, ChatMessage>();
  for (const m of current) byId.set(m.id, m);
  const confirmedClientIds = new Set<string>();
  for (const m of incoming) {
    if (!m.id.startsWith('local:')) confirmedClientIds.add(`${m.senderId}|${m.clientId}`);
    const prev = byId.get(m.id);
    if (!prev || version(m) >= version(prev)) byId.set(m.id, m);
  }
  const out: ChatMessage[] = [];
  for (const m of byId.values()) {
    if (m.id.startsWith('local:') && confirmedClientIds.has(`${m.senderId}|${m.clientId}`)) continue;
    out.push(m);
  }
  return out.sort(compareDesc);
}

function version(m: ChatMessage): number {
  return Math.max(m.createdAt, m.openedAt ?? 0, m.editedAt ?? 0, m.deletedAt ?? 0);
}

/** Estado que se muestra en un mensaje propio. Entregado/leído solo con confirmación real de la pareja. */
export function displayStatus(m: ChatMessage, partnerState: ChatReadState | null): ChatDisplayStatus {
  if (m.status !== 'sent') return m.status;
  if (partnerState) {
    if (partnerState.lastReadAt >= m.createdAt) return 'read';
    if (partnerState.lastDeliveredAt >= m.createdAt) return 'delivered';
  }
  return 'sent';
}

export function canEdit(m: ChatMessage, uid: string, now = Date.now()): boolean {
  return (
    m.senderId === uid &&
    m.status === 'sent' &&
    !m.sticker && m.type === 'text' &&
    !m.deletedAt &&
    now - m.createdAt <= CHAT_EDIT_WINDOW_MS
  );
}

const DAY_MS = 86_400_000;

function localDayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

/** "Hoy", "Ayer", "martes", "3 de marzo" o "3 de marzo de 2025". */
export function dayLabel(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const today = new Date(now);
  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const startD = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((startToday - startD) / DAY_MS);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Ayer';
  if (diff > 1 && diff < 7) return WEEKDAYS[d.getDay()].replace(/^./, (c) => c.toUpperCase());
  const base = `${d.getDate()} de ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === today.getFullYear() ? base : `${base} de ${d.getFullYear()}`;
}

export type ChatRow =
  | {
      kind: 'message';
      key: string;
      message: ChatMessage;
      /** primero (visualmente arriba) de un grupo seguido del mismo remitente */
      groupStart: boolean;
      /** último (visualmente abajo) del grupo: aquí va la hora/estado */
      groupEnd: boolean;
    }
  | { kind: 'day'; key: string; label: string }
  | { kind: 'unread'; key: string; count: number };

const GROUP_GAP_MS = 5 * 60_000;

/**
 * Convierte la lista (más nuevo primero) en filas para la FlatList invertida:
 * separadores de fecha, agrupación de mensajes y la marca "mensajes nuevos".
 */
export function buildRows(messages: ChatMessage[], opts: { firstUnreadId?: string | null; unreadCount?: number; now?: number } = {}): ChatRow[] {
  const rows: ChatRow[] = [];
  const now = opts.now ?? Date.now();
  for (let i = 0; i < messages.length; i += 1) {
    const m = messages[i];
    const newer = messages[i - 1]; // visualmente debajo
    const older = messages[i + 1]; // visualmente arriba
    const sameAsNewer = !!newer && newer.senderId === m.senderId && newer.createdAt - m.createdAt < GROUP_GAP_MS && localDayKey(newer.createdAt) === localDayKey(m.createdAt);
    const sameAsOlder = !!older && older.senderId === m.senderId && m.createdAt - older.createdAt < GROUP_GAP_MS && localDayKey(older.createdAt) === localDayKey(m.createdAt);
    rows.push({ kind: 'message', key: m.id, message: m, groupStart: !sameAsOlder, groupEnd: !sameAsNewer });
    if (opts.firstUnreadId && m.id === opts.firstUnreadId) {
      rows.push({ kind: 'unread', key: `unread-${m.id}`, count: opts.unreadCount ?? 0 });
    }
    if (!older || localDayKey(older.createdAt) !== localDayKey(m.createdAt)) {
      rows.push({ kind: 'day', key: `day-${localDayKey(m.createdAt)}`, label: dayLabel(m.createdAt, now) });
    }
  }
  return rows;
}

/** Trozos de texto con los enlaces separados, para pintarlos tocables. */
export function splitLinks(text: string): { text: string; url?: string }[] {
  const parts: { text: string; url?: string }[] = [];
  const re = /\b((?:https?:\/\/|www\.)[^\s<>"']+[^\s<>"'.,;:!?)\]])/gi;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    const raw = match[1];
    parts.push({ text: raw, url: raw.toLowerCase().startsWith('www.') ? `https://${raw}` : raw });
    last = match.index + raw.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

/** Primer mensaje de la pareja sin leer (el más antiguo después de mi marca de leído). */
export function firstUnread(messages: ChatMessage[], uid: string, myLastReadAt: number): { id: string | null; count: number } {
  let id: string | null = null;
  let count = 0;
  for (const m of messages) {
    if (m.senderId !== uid && !m.deletedAt && m.createdAt > myLastReadAt) {
      id = m.id; // la lista va de nuevo a viejo: el último que cumple es el más antiguo
      count += 1;
    }
  }
  return { id, count };
}
