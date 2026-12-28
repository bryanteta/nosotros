/**
 * Lógica pura del chat (sin React ni red), para poder probarla con Jest.
 */
import type {
  ChatDisplayStatus,
  ChatMessage,
  ChatOutboxItem,
  ChatReactionsMap,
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
    type: o.media?.type ?? o.upload?.type ?? 'text',
    ...(o.media && { media: o.media }),
    ...(o.upload && { upload: o.upload }),
    body: o.body,
    replyToId: o.replyToId,
    createdAt: o.createdAt,
    editedAt: null,
    deletedAt: null,
    status: o.failed ? 'failed' : sending ? 'sending' : 'pending',
    error: o.error,
  };
}

/**
 * Siguiente mensaje de la cola que se puede enviar, en orden de escritura. Un archivo que aún sube no
 * detiene los textos; los archivos elegidos juntos sí esperan a los anteriores de su grupo, salvo a los
 * que agotaron sus intentos (stalled).
 */
export function nextToSend(
  outbox: ChatOutboxItem[],
  tried: Set<string>,
  stalled: (clientId: string) => boolean = () => false,
): ChatOutboxItem | undefined {
  const blocked = new Set<string>();
  for (const o of [...outbox].sort((a, b) => a.createdAt - b.createdAt)) {
    const batch = o.upload?.batch;
    if (o.failed || tried.has(o.clientId)) continue;
    if (o.upload && !o.media) {
      if (batch && !stalled(o.clientId)) blocked.add(batch);
      continue;
    }
    if (batch && blocked.has(batch)) continue;
    return o;
  }
  return undefined;
}

/** Mensajes de mi pareja posteriores a lo último que vi (lo que hay sin ver más abajo) */
export function unseenCount(messages: ChatMessage[], uid: string, seenThrough: number): number {
  let count = 0;
  for (const m of messages) {
    if (m.createdAt <= seenThrough) break;
    if (m.senderId !== uid && !m.deletedAt) count += 1;
  }
  return count;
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
  const updates = new Map<string, ChatMessage>();
  const confirmedClientIds = new Set<string>();
  for (const m of incoming) {
    if (!m.id.startsWith('local:')) confirmedClientIds.add(`${m.senderId}|${m.clientId}`);
    const prev = updates.get(m.id);
    if (!prev || version(m) >= version(prev)) updates.set(m.id, m);
  }
  // Se recorre lo que ya hay una sola vez. Lo que no cambió conserva el mismo objeto, para
  // que su burbuja no se vuelva a pintar en cada sincronización.
  const out: ChatMessage[] = [];
  let changed = false;
  let sorted = true;
  const push = (m: ChatMessage) => {
    if (out.length && compareDesc(out[out.length - 1], m) > 0) sorted = false;
    out.push(m);
  };
  for (const m of current) {
    if (m.id.startsWith('local:') && confirmedClientIds.has(`${m.senderId}|${m.clientId}`)) {
      changed = true;
      continue;
    }
    const next = updates.get(m.id);
    updates.delete(m.id);
    if (next && next !== m && version(next) >= version(m) && !sameMessage(m, next)) {
      changed = true;
      push(next);
    } else push(m);
  }
  const added = [...updates.values()].filter(
    (m) => !(m.id.startsWith('local:') && confirmedClientIds.has(`${m.senderId}|${m.clientId}`)),
  );
  if (!added.length) return changed || !sorted ? (sorted ? out : out.sort(compareDesc)) : current;
  added.sort(compareDesc);
  if (!sorted) return out.concat(added).sort(compareDesc);
  // Lo normal: una página más vieja o un mensaje más nuevo. No hace falta ordenar todo
  if (!out.length || compareDesc(out[out.length - 1], added[0]) <= 0) return out.concat(added);
  if (compareDesc(added[added.length - 1], out[0]) <= 0) return added.concat(out);
  return out.concat(added).sort(compareDesc);
}

/**
 * Cambios sueltos (edición, borrado, lectura) de mensajes más viejos que lo cargado: se descartan. Añadirlos
 * dejaría un hueco, porque la página siguiente se pide desde el más viejo que hay. Se leerán al subir.
 */
export function withinLoaded(current: ChatMessage[], incoming: ChatMessage[], hasMore: boolean): ChatMessage[] {
  const oldest = current[current.length - 1];
  if (!hasMore || !oldest || incoming.every((m) => compareDesc(m, oldest) <= 0)) return incoming;
  return incoming.filter((m) => compareDesc(m, oldest) <= 0);
}

/**
 * Primera página del servidor sobre la copia local. Si entre las dos faltan mensajes (llegaron más de
 * una página desde la última vez) la copia se descarta: unirlas dejaría un hueco que nunca se llena.
 */
export function joinFirstPage(saved: ChatMessage[], page: ChatMessage[], pageSize: number): ChatMessage[] {
  if (!page.length) return [];
  const ids = new Set(page.map((m) => m.id));
  const newest = page[0].createdAt;
  const oldest = page[page.length - 1].createdAt;
  const joined = page.length < pageSize || saved.some((m) => ids.has(m.id));
  // Lo más nuevo que la página llegó en vivo mientras se pedía
  return mergeMessages(
    saved.filter((m) => m.createdAt > newest || (joined && m.createdAt < oldest)),
    page,
  );
}

/** Mismo contenido visible (dos descargas del mismo mensaje dan objetos distintos) */
export function sameMessage(a: ChatMessage, b: ChatMessage): boolean {
  return (
    a.id === b.id &&
    a.body === b.body &&
    a.status === b.status &&
    a.error === b.error &&
    a.type === b.type &&
    a.sticker === b.sticker &&
    a.replyToId === b.replyToId &&
    a.createdAt === b.createdAt &&
    (a.editedAt ?? null) === (b.editedAt ?? null) &&
    (a.deletedAt ?? null) === (b.deletedAt ?? null) &&
    (a.openedAt ?? null) === (b.openedAt ?? null) &&
    (a.expiresAt ?? null) === (b.expiresAt ?? null) &&
    a.media?.path === b.media?.path &&
    a.media?.cover === b.media?.cover &&
    !!a.media?.mini === !!b.media?.mini &&
    a.media?.wave === b.media?.wave &&
    !!a.media?.once === !!b.media?.once &&
    (a.media?.duration ?? null) === (b.media?.duration ?? null)
  );
}

function version(m: ChatMessage): number {
  return Math.max(m.createdAt, m.openedAt ?? 0, m.editedAt ?? 0, m.deletedAt ?? 0);
}

/** Pone las reacciones recién leídas de esos mensajes; lo que no cambió conserva su objeto */
export function mergeReactions(prev: ChatReactionsMap, ids: string[], fresh: ChatReactionsMap): ChatReactionsMap {
  let next = prev;
  for (const id of ids) {
    const a = prev[id];
    const b = fresh[id];
    const keys = Object.keys(b ?? {});
    if (a === b || (keys.length === Object.keys(a ?? {}).length && keys.every((k) => a?.[k] === b?.[k]))) continue;
    if (next === prev) next = { ...prev };
    if (b) next[id] = b;
    else delete next[id];
  }
  return next;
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

/** Día local de cada fecha. Recuerda el último día: los mensajes seguidos casi siempre lo comparten */
function dayReader(): (ms: number) => string {
  let from = 0;
  let to = 0;
  let key = '';
  return (ms) => {
    if (ms < from || ms >= to || !key) {
      const d = new Date(ms);
      from = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      to = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
      key = localDayKey(ms);
    }
    return key;
  };
}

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
 * Con `previous`, las filas que no cambiaron conservan su objeto y la lista no las repinta.
 */
export function buildRows(messages: ChatMessage[], opts: { firstUnreadId?: string | null; unreadCount?: number; now?: number; previous?: ChatRow[] } = {}): ChatRow[] {
  const rows: ChatRow[] = [];
  const old = new Map<string, ChatRow>();
  for (const r of opts.previous ?? []) old.set(r.key, r);
  const dayOf = dayReader();
  const add = (r: ChatRow) => {
    const p = old.get(r.key);
    rows.push(p && sameRow(p, r) ? p : r);
  };
  let newerDay = '';
  let day = messages.length ? dayOf(messages[0].createdAt) : '';
  const now = opts.now ?? Date.now();
  for (let i = 0; i < messages.length; i += 1) {
    const m = messages[i];
    const newer = messages[i - 1]; // visualmente debajo
    const older = messages[i + 1]; // visualmente arriba
    const olderDay = older ? dayOf(older.createdAt) : '';
    const sameAsNewer = !!newer && newer.senderId === m.senderId && newer.createdAt - m.createdAt < GROUP_GAP_MS && newerDay === day;
    const sameAsOlder = !!older && older.senderId === m.senderId && m.createdAt - older.createdAt < GROUP_GAP_MS && olderDay === day;
    // clientId no cambia al confirmarse: la burbuja sigue montada y su estado puede hacer transición
    add({ kind: 'message', key: m.clientId ? `${m.senderId}|${m.clientId}` : m.id, message: m, groupStart: !sameAsOlder, groupEnd: !sameAsNewer });
    if (opts.firstUnreadId && m.id === opts.firstUnreadId) {
      add({ kind: 'unread', key: `unread-${m.id}`, count: opts.unreadCount ?? 0 });
    }
    if (!older || olderDay !== day) {
      add({ kind: 'day', key: `day-${day}`, label: dayLabel(m.createdAt, now) });
    }
    newerDay = day;
    day = olderDay;
  }
  return rows;
}

/** Fotos y audios en las filas visibles y las cercanas (lo único que se descarga por adelantado) */
export function mediaNear(rows: ChatRow[], first: number, last: number, around = 8): string[] {
  const out: string[] = [];
  for (const r of rows.slice(Math.max(0, first - around), last + around + 1))
    if (r.kind === 'message' && r.message.media && !r.message.media.once) out.push(r.message.media.path);
  return out;
}

function sameRow(a: ChatRow, b: ChatRow): boolean {
  if (a.kind === 'message' && b.kind === 'message')
    return a.message === b.message && a.groupStart === b.groupStart && a.groupEnd === b.groupEnd;
  if (a.kind === 'day' && b.kind === 'day') return a.label === b.label;
  return a.kind === 'unread' && b.kind === 'unread' && a.count === b.count;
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

/** Filas que se añaden de una vez al bajar desde un mensaje lejano */
export const WINDOW_STEP = 40;
/** Primera fila que se muestra: la del mensaje de esa hora o el anterior. null = todo, desde el último */
export function windowStart(rows: ChatRow[], at: number | null): number {
  if (at === null) return 0;
  const i = rows.findIndex((r) => r.kind === 'message' && r.message.createdAt <= at);
  return Math.max(0, i);
}
/** Hora desde la que mostrar al añadir `step` filas más nuevas. null cuando ya se llega al último */
export function growWindow(rows: ChatRow[], at: number, step = WINDOW_STEP): number | null {
  for (let i = windowStart(rows, at) - step; i > 0; i -= 1) {
    const r = rows[i];
    if (r.kind === 'message') return r.message.createdAt;
  }
  return null;
}
