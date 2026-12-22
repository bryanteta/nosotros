import {parseActivity,type Activity} from './chatPresence';
import type { MessageInfo } from './messageInfo';
import { parseWave } from './voiceWave';
import { allowsHeart, HEART_COOLDOWN_MS, limiter, type RoomPeer } from './chatHeart';
/**
 * Acceso a Supabase para el chat. La seguridad real está en RLS y en las
 * funciones de supabase/migrations/20261220_001_chat.sql: aquí solo se llama.
 */
import {validSpark,type Spark} from './chispa';
import type { RealtimeChannel } from '@supabase/supabase-js';
import type {
  ChatMessage,
  ChatOutboxItem,
  ChatPreferences,
  ChatReactionsMap,
  ChatReadState,
} from '../types/chat';
import { CHAT_PAGE_SIZE, DEFAULT_CHAT_PREFERENCES } from '../types/chat';
import { supabase } from './supabase';

type Row = Record<string, any>;
export type Unsubscribe = () => void;

const MS = (iso: string | null | undefined) => (iso ? Date.parse(iso) : null);
const ISO = (ms: number) => new Date(ms).toISOString();
/** PostgreSQL conserva microsegundos que Date.parse descarta al leer el mensaje */
const endOfMs = (ms: number) => ISO(ms).replace('Z', '999Z');

/** Error del servidor que no se arregla reintentando (permiso, validación…). */
export class ChatRejectedError extends Error {}

function fail(error: { message: string; code?: string } | null, scope: string): never {
  const msg = error?.message ?? 'Error desconocido';
  // Los errores de red de fetch no traen código de Postgres
  if (error?.code && !/^(PGRST00|08)/.test(error.code)) throw new ChatRejectedError(translate(msg));
  throw new Error(`${scope}: ${msg}`);
}

function translate(msg: string): string {
  if (/row-level security|permission denied/i.test(msg)) return 'No tienes permiso para esto. ¿Sigues vinculado con tu pareja?';
  if (/chat_body_present|violates check/i.test(msg)) return 'El mensaje no es válido.';
  return msg;
}

export const toMessage = (r: Row): ChatMessage => ({
  id: r.id,
  clientId: r.client_message_id,
  coupleId: r.couple_id,
  senderId: r.sender_id,
  type: r.message_type,
  sticker: r.message_type === "text" && typeof r.media_meta?.sticker === "string" ? r.media_meta.sticker : undefined,
  media: r.media_path ? { type: r.message_type, path: r.media_path, once: r.once_only, cover:r.once_only?undefined:r.media_meta?.cover, mini: r.once_only ? undefined : r.media_meta?.mini === true || undefined, wave: r.once_only ? undefined : parseWave(r.media_meta?.wave), duration: r.media_meta?.duration } : undefined,
  body: r.body,
  replyToId: r.reply_to_id,
  createdAt: MS(r.created_at) ?? 0,
  expiresAt: MS(r.expires_at),
  openedAt: MS(r.opened_at),
  editedAt: MS(r.edited_at),
  deletedAt: MS(r.deleted_at),
  status: 'sent',
});

const MESSAGE_COLUMNS = '*' as const;

// ─── Mensajes ───────────────────────────────────────────────────────────────

/** Página de mensajes más nuevos primero. `before` = el más antiguo que ya tengo. */
export async function fetchPage(
  coupleId: string,
  before?: ChatMessage | null,
  size = CHAT_PAGE_SIZE,
): Promise<ChatMessage[]> {
  let q = supabase
    .from('chat_messages')
    .select(MESSAGE_COLUMNS)
    .eq('couple_id', coupleId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(size);
  // Incluye el milisegundo completo del último: PostgreSQL guarda microsegundos que aquí se pierden y
  // los mensajes programados comparten hora. Los repetidos los descarta mergeMessages.
  if (before) q = q.lte('created_at', endOfMs(before.createdAt));
  const { data, error } = await q;
  if (error) fail(error, 'cargar mensajes');
  return (data ?? []).map(toMessage);
}

/** Lo que llegó o cambió desde `sinceMs` (tras una reconexión). */
export async function serverTime(){
  const {data,error}=await supabase.rpc('chat_sync_time');
  return error ? 0 : Date.parse(data)||0;
}

export async function fetchChangedSince(coupleId:string,sinceMs:number,untilMs:number):Promise<ChatMessage[]> {
  const result:ChatMessage[]=[];
  let cursor:Row|undefined;
  for(;;){
    let query=supabase.from('chat_messages').select(MESSAGE_COLUMNS)
      .eq('couple_id',coupleId).gte('updated_at',ISO(sinceMs-5000)).lte('updated_at',ISO(untilMs+1))
      .order('updated_at').order('id').limit(300);
    if(cursor) query=query.or(`updated_at.gt.${cursor.updated_at},and(updated_at.eq.${cursor.updated_at},id.gt.${cursor.id})`);
    const {data,error}=await query;
    if(error)fail(error,'sincronizar');
    if(!data?.length)break;
    result.push(...data.map(toMessage));
    cursor=data[data.length-1];
    if(data.length<300)break;
  }
  return result;
}


export async function fetchMessage(id: string): Promise<ChatMessage | null> {
  const { data, error } = await supabase.from('chat_messages').select(MESSAGE_COLUMNS).eq('id', id).maybeSingle();
  if (error) fail(error, 'cargar mensaje');
  return data ? toMessage(data) : null;
}

/** Envía un mensaje de la cola. Si ya se había guardado (reintento), devuelve el existente. */
export async function insertMessage(o: ChatOutboxItem): Promise<ChatMessage> {
  const { data, error } = await supabase
    .from('chat_messages')
    .insert({
      client_message_id: o.clientId,
      couple_id: o.coupleId,
      sender_id: o.senderId,
      message_type: o.media?.type ?? 'text',
      media_path: o.media?.path ?? null,
      media_meta: o.sticker ? { sticker: o.sticker } : o.media ? { duration: o.media.duration, once: !!o.media.once, cover:o.media.once?undefined:o.media.cover, mini: o.media.once ? undefined : o.media.mini, wave: o.media.once ? undefined : o.media.wave } : null,
      body: o.body,
      reply_to_id: o.replyToId,
    })
    .select(MESSAGE_COLUMNS)
    .single();
  if (!error && data) return toMessage(data);
  if (error?.code === '23505') {
    const existing = await supabase
      .from('chat_messages')
      .select(MESSAGE_COLUMNS)
      .eq('sender_id', o.senderId)
      .eq('client_message_id', o.clientId)
      .maybeSingle();
    if (existing.data) return toMessage(existing.data);
  }
  // La respuesta citaba un mensaje que ya no existe: se manda sin la cita
  if (error && /respuesta no pertenece/i.test(error.message) && o.replyToId) {
    return insertMessage({ ...o, replyToId: null });
  }
  fail(error, 'enviar');
}

export async function editMessage(id: string, body: string): Promise<void> {
  const { error } = await supabase.rpc('chat_edit_message', { message_id: id, new_body: body });
  if (error) fail(error, 'editar');
}

export async function deleteForBoth(id: string): Promise<void> {
  const { error } = await supabase.rpc('chat_delete_message', { message_id: id });
  if (error) fail(error, 'eliminar');
}

export async function hideForMe(uid: string, id: string): Promise<void> {
  const { error } = await supabase.from('chat_hidden_messages').insert({ user_id: uid, message_id: id });
  if (error && error.code !== '23505') fail(error, 'ocultar');
}

export async function fetchHiddenIds(uid: string): Promise<Set<string>> {
  const { data, error } = await supabase.from('chat_hidden_messages').select('message_id').eq('user_id', uid);
  if (error) fail(error, 'ocultos');
  return new Set((data ?? []).map((r: Row) => r.message_id as string));
}

export async function fetchFavoriteIds(uid: string): Promise<Set<string>> {
  const { data, error } = await supabase.from('chat_favorites').select('message_id').eq('user_id', uid);
  if (error) fail(error, 'favoritos');
  return new Set((data ?? []).map((r: Row) => r.message_id as string));
}

export async function setFavorite(uid: string, id: string, on: boolean): Promise<void> {
  const { error } = on
    ? await supabase.from('chat_favorites').insert({ user_id: uid, message_id: id })
    : await supabase.from('chat_favorites').delete().eq('user_id', uid).eq('message_id', id);
  if (error && error.code !== '23505') fail(error, 'favorito');
}

/** Un día del calendario del teléfono: from incluido, to excluido */
export interface Day {
  from: number;
  to: number;
}

/** Primer mensaje de ese día o, si no hubo, el más cercano antes o después */
export async function messageNear(coupleId: string, day: Day, visible: (m: ChatMessage) => boolean) {
  const ask = async (from: number | null, to: number | null, ascending: boolean) => {
    let q = supabase.from('chat_messages').select(MESSAGE_COLUMNS).eq('couple_id', coupleId).is('deleted_at', null);
    if (from !== null) q = q.gte('created_at', ISO(from));
    if (to !== null) q = q.lt('created_at', ISO(to));
    const { data, error } = await q.order('created_at', { ascending }).limit(20);
    if (error) fail(error, 'buscar');
    return (data ?? []).map(toMessage).find(visible) ?? null;
  };
  const exact = await ask(day.from, day.to, true);
  if (exact) return { message: exact, exact: true };
  const [before, after] = await Promise.all([ask(null, day.from, false), ask(day.to, null, true)]);
  const near = !before || (after && after.createdAt - day.to < day.from - before.createdAt) ? after : before;
  return near ? { message: near, exact: false } : null;
}

export type GalleryKind = 'image' | 'video' | 'voice' | 'link';
/**
 * Página de la galería, de lo más nuevo a lo más viejo. Nunca incluye eliminados ni archivos de una
 * sola vez; los temporales vencidos no los entrega la base de datos (RLS).
 */
export async function fetchGallery(coupleId: string, kind: GalleryKind, before: number | null, size: number) {
  let q = supabase
    .from('chat_messages')
    .select(MESSAGE_COLUMNS)
    .eq('couple_id', coupleId)
    .eq('once_only', false)
    .is('deleted_at', null)
    .eq('message_type', kind === 'link' ? 'text' : kind);
  if (kind === 'link') q = q.or('body.ilike.*http*,body.ilike.*www.*');
  if (before !== null) q = q.lte('created_at', endOfMs(before));
  const { data, error } = await q.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(size);
  if (error) fail(error, 'galería');
  return (data ?? []).map(toMessage);
}

/** Busca texto en la conversación (respeta eliminados y ocultos; RLS respeta la pareja). */
export async function searchMessages(coupleId: string, query: string, ids?: string[], mediaOnly = false, day?: Day | null): Promise<ChatMessage[]> {
  let q = supabase
    .from('chat_messages')
    .select(MESSAGE_COLUMNS)
    .eq('couple_id', coupleId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(60);

  if(mediaOnly) q=q.neq('message_type','text');
  if (day) q = q.gte('created_at', ISO(day.from)).lt('created_at', ISO(day.to));
  const text = query.trim().replace(/[%_\\,()]/g, ' ');
  if (text) q = q.ilike('body', `%${text}%`);
  if (ids) {
    if (!ids.length) return [];
    q = q.in('id', ids.slice(0, 300));
  }
  const { data, error } = await q;
  if (error) fail(error, 'buscar');
  return (data ?? []).filter(row=>!row.once_only).map(toMessage);
}

// ─── Reacciones ─────────────────────────────────────────────────────────────

export async function fetchReactions(coupleId: string, messageIds: string[]): Promise<ChatReactionsMap> {
  const ids = messageIds.filter((id) => !id.startsWith('local:'));
  const map: ChatReactionsMap = {};
  if (!ids.length) return map;
  // Saltar muy atrás trae cientos de mensajes: pedir las de toda la pareja son 1 o 2 consultas, no decenas
  if (ids.length > 240) {
    const wanted = new Set(ids);
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from('chat_reactions')
        .select('message_id, user_id, emoji')
        .eq('couple_id', coupleId)
        .not('emoji', 'is', null)
        .order('message_id')
        .order('user_id')
        .range(from, from + 999);
      if (error) fail(error, 'reacciones');
      for (const r of data ?? []) if (wanted.has(r.message_id)) (map[r.message_id] ??= {})[r.user_id] = r.emoji;
      if ((data?.length ?? 0) < 1000) return map;
    }
  }
  for (let offset=0;offset<ids.length;offset+=80) {
    const { data, error } = await supabase
      .from('chat_reactions')
      .select('message_id, user_id, emoji')
      .eq('couple_id', coupleId)
      .in('message_id', ids.slice(offset,offset+80))
      .not('emoji', 'is', null);
    if (error) fail(error, 'reacciones');
    for (const r of data ?? []) {
      (map[r.message_id] ??= {})[r.user_id] = r.emoji;
    }
  }
  return map;
}

/** Pone, cambia o quita (emoji null) MI reacción. Nunca toca la de la pareja. */
export async function setReaction(coupleId: string, uid: string, messageId: string, emoji: string | null): Promise<void> {
  const upd = await supabase
    .from('chat_reactions')
    .update({ emoji })
    .eq('message_id', messageId)
    .eq('user_id', uid)
    .select('message_id');
  if (upd.error) fail(upd.error, 'reaccionar');
  if (upd.data?.length || emoji === null) return;
  const ins = await supabase.from('chat_reactions').insert({ message_id: messageId, user_id: uid, couple_id: coupleId, emoji });
  if (ins.error?.code === '23505') return setReaction(coupleId, uid, messageId, emoji);
  if (ins.error) fail(ins.error, 'reaccionar');
}

// ─── Entregado / leído ──────────────────────────────────────────────────────

const toReadState = (r: Row): ChatReadState => ({
  userId: r.user_id,
  lastReadAt: MS(r.last_read_at) ?? 0,
  lastDeliveredAt: MS(r.last_delivered_at) ?? 0,
});

export async function fetchReadStates(coupleId: string): Promise<ChatReadState[]> {
  const { data, error } = await supabase
    .from('chat_read_state')
    .select('user_id, last_read_at, last_delivered_at')
    .eq('couple_id', coupleId);
  if (error) fail(error, 'leídos');
  return (data ?? []).map(toReadState);
}

/**
 * Confirma hasta qué mensaje llegó / se leyó en ESTE teléfono.
 * activeSeconds > 0 = el chat está abierto en pantalla (el servidor no manda push);
 * 0 = se cerró; undefined = no cambia.
 */
export async function markChat(deliveredMs: number | null, readMs: number | null, activeSeconds?: number): Promise<void> {
  const { error } = await supabase.rpc('chat_mark', {
    delivered_until: deliveredMs ? endOfMs(deliveredMs) : null,
    read_until: readMs ? endOfMs(readMs) : null,
    active_seconds: activeSeconds ?? null,
  });
  if (error) throw new Error(`marcar: ${error.message}`);
}

export async function fetchUnreadCount(): Promise<number> {
  const { data, error } = await supabase.rpc('chat_unread_count');
  if (error) throw new Error(error.message);
  return typeof data === 'number' ? data : 0;
}

/** Hora del último mensaje de la pareja que este teléfono ya descargó. */
/** Hasta dónde leí yo, aunque no comparta mis confirmaciones. null si el servidor aún no lo ofrece. */
export async function fetchMyReadAt(): Promise<number | null> {
  const { data, error } = await supabase.rpc('chat_my_read_at');
  return error ? null : MS(data);
}

const openedSent = new Set<string>();
/** Avisa una vez de que abrí o reproduje algo de mi pareja; la hora la pone el servidor. */
export async function markOpened(messageId: string): Promise<void> {
  if (openedSent.has(messageId)) return;
  openedSent.add(messageId);
  try {
    const { error } = await supabase.rpc('chat_opened', { mid: messageId });
    if (error) throw new Error(error.message);
  } catch {
    // Podrá registrarse si se vuelve a abrir
    openedSent.delete(messageId);
  }
}

/** Horas registradas de un mensaje mío. La base de datos solo devuelve lo que la pareja comparte. */
export async function fetchMessageInfo(messageId: string, partnerId: string | null): Promise<MessageInfo> {
  const [events, shares] = await Promise.all([
    supabase.from('chat_message_events').select('kind, at').eq('message_id', messageId),
    partnerId ? supabase.rpc('chat_shares_receipts', { who: partnerId }) : { data: true, error: null },
  ]);
  const error = events.error ?? shares.error;
  if (error) throw new Error(error.message);
  const at = (kind: string) => MS(events.data?.find((e: Row) => e.kind === kind)?.at) ?? undefined;
  return { deliveredAt: at('delivered'), readAt: at('read'), openedAt: at('opened'), shared: shares.data !== false };
}

export async function latestPartnerMessageAt(coupleId: string, uid: string): Promise<number | null> {
  const { data, error } = await supabase
    .from('chat_messages')
    .select('created_at')
    .eq('couple_id', coupleId)
    .neq('sender_id', uid)
    .order('created_at', { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  return MS(data?.[0]?.created_at);
}

// ─── Preferencias ───────────────────────────────────────────────────────────

export async function fetchPreferences(uid: string): Promise<ChatPreferences> {
  const { data, error } = await supabase.from('chat_preferences').select('*').eq('user_id', uid).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return DEFAULT_CHAT_PREFERENCES;
  const muted = data.muted_until === 'infinity' ? Infinity : MS(data.muted_until);
  return {
    notify: data.notify,
    showPreview: data.show_preview,
    sound: data.sound,
    vibrate: data.vibrate,
    mutedUntil: muted,
    shareReceipts: data.share_receipts !== false,
    statusNotify: data.status_notify !== false,
  };
}

/** Aparte de las demás: es una decisión de privacidad y no debe cambiar al guardar otra cosa. */
export async function saveShareReceipts(uid: string, share: boolean): Promise<void> {
  const { error } = await supabase.from('chat_preferences').upsert({ user_id: uid, share_receipts: share });
  if (error) throw new Error(translate(error.message));
}

/** Avisos de los estados temporales de mi pareja (los envía el servidor). */
export async function saveStatusNotify(uid: string, on: boolean): Promise<void> {
  const { error } = await supabase.from('chat_preferences').upsert({ user_id: uid, status_notify: on });
  if (error) throw new Error(translate(error.message));
}

export async function savePreferences(uid: string, p: ChatPreferences): Promise<void> {
  let timeZone = 'America/Mexico_City';
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || timeZone;
  } catch {
    // Hermes sin Intl completo: se queda la zona por defecto
  }
  const { error } = await supabase.from('chat_preferences').upsert({
    user_id: uid,
    notify: p.notify,
    show_preview: p.showPreview,
    sound: p.sound,
    vibrate: p.vibrate,
    muted_until: p.mutedUntil === null ? null : p.mutedUntil === Infinity ? 'infinity' : ISO(p.mutedUntil),
    time_zone: timeZone,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(translate(error.message));
}

// ─── Tiempo real ────────────────────────────────────────────────────────────

let seq = 0;

export interface ChatRealtimeHandlers {
  onMessage: (m: ChatMessage) => void;
  onReaction: (messageId: string, userId: string, emoji: string | null) => void;
  onReadState: (s: ChatReadState) => void;
  /** Conectado (también tras reconectar): hay que pedir lo que se perdió */
  onConnected: () => void;
  onDisconnected: () => void;
}

type Feed = { channel: RealtimeChannel; connected: boolean; listeners: Set<Partial<ChatRealtimeHandlers>> };
const feeds = new Map<string, Feed>();

/**
 * Un solo canal de cambios por pareja para toda la app. Lo comparten la pantalla del chat y el
 * contador de no leídos; antes cada uno abría el suyo y cada mensaje llegaba dos veces.
 */
export function subscribeChat(coupleId: string, h: Partial<ChatRealtimeHandlers>): Unsubscribe {
  const feed = feeds.get(coupleId) ?? openFeed(coupleId);
  feed.listeners.add(h);
  // Quien llega con el canal ya abierto también debe pedir lo que se perdió
  if (feed.connected) queueMicrotask(() => feed.listeners.has(h) && h.onConnected?.());
  return () => {
    if (!feed.listeners.delete(h) || feed.listeners.size) return;
    if (feeds.get(coupleId) === feed) feeds.delete(coupleId);
    void supabase.removeChannel(feed.channel);
  };
}

function openFeed(coupleId: string): Feed {
  seq += 1;
  const listeners: Feed['listeners'] = new Set();
  const tell = (run: (h: Partial<ChatRealtimeHandlers>) => void) => [...listeners].forEach(run);
  const filter = `couple_id=eq.${coupleId}`;
  const feed = { connected: false, listeners } as Feed;
  feeds.set(coupleId, feed);
  feed.channel = supabase
    .channel(`chat-db-${coupleId}-${seq}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_messages', filter }, (p) => {
      if (p.new && (p.new as Row).id) {
        const m = toMessage(p.new as Row);
        tell((h) => h.onMessage?.(m));
      }
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_reactions', filter }, (p) => {
      const r = p.new as Row;
      if (r?.message_id) tell((h) => h.onReaction?.(r.message_id, r.user_id, r.emoji ?? null));
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'chat_read_state', filter }, (p) => {
      const r = p.new as Row;
      if (r?.user_id) tell((h) => h.onReadState?.(toReadState(r)));
    })
    .subscribe((status) => {
      feed.connected = status === 'SUBSCRIBED';
      if (feed.connected) tell((h) => h.onConnected?.());
      else tell((h) => h.onDisconnected?.());
    });
  return feed;
}

/** Lo que esta persona permite mostrar mientras tiene el chat abierto */
export interface RoomPermissions {
  visible: boolean;
  heart: boolean;
}
export interface RoomHandlers {
  onActivity: (activity: Activity | null) => void;
  onHere: (here: boolean) => void;
  onSpark: (peer: Spark | null) => void;
  /** La pareja está dentro y también permite el corazón */
  onHeartReady: (ready: boolean) => void;
  onHeart: () => void;
}
// Fuera de la sala: salir y volver a entrar al chat no se salta el límite
const heartOut = limiter(HEART_COOLDOWN_MS);
// Un poco menos al recibir, por si la red junta dos envíos válidos
const heartIn = limiter(HEART_COOLDOWN_MS - 500);

export interface ChatRoom {
  spark: (value:Spark|null)=>Promise<boolean>;
  signal: (activity: Activity|null) => void;
  /** Envía un corazón. false si no se puede ahora (límite, sin conexión o sin permiso de ambos) */
  heart: () => Promise<boolean>;
  allow: (value: RoomPermissions) => void;
  leave: () => Promise<unknown>;
}

/**
 * Canal privado "chat:<pareja>" (autorizado por RLS en realtime.messages):
 * "escribiendo…" por Broadcast y "en el chat" por Presence. No toca la base de datos.
 */
export function joinChatRoom(
  coupleId: string,
  uid: string,
  partnerId: string | undefined,
  { onActivity, onHere, onSpark, onHeartReady, onHeart }: RoomHandlers,
  mine: RoomPermissions,
): ChatRoom {
  let channel: RealtimeChannel | null = supabase.channel(`chat:${coupleId}`, {
    config: { private: true, broadcast: { self: false }, presence: { key: uid } },
  });
  let joined = false;
  let peerHeart = false;
  let mySpark: Spark | null = null;
  // Cada anuncio reemplaza al anterior: siempre va completo para no borrar la partida de Chispa
  const announce = async () =>
    channel?.track({
      at: Date.now(),
      ...(mySpark && { spark: mySpark }),
      ...(mine.heart && { heart: true }),
    });
  const empty = () => {
    peerHeart = false;
    onHere(false);
    onActivity(null);
    onSpark(null);
    onHeartReady(false);
  };
  channel
    .on('broadcast', { event: 'heart' }, ({ payload }) => {
      if (!channel || !partnerId || payload?.uid !== partnerId) return;
      if (mine.visible && mine.heart && peerHeart && heartIn()) onHeart();
    })
    .on('broadcast', { event: 'typing' }, ({ payload }) => {
      if (channel && partnerId && payload?.uid === partnerId)
        onActivity(parseActivity(payload.activity) ?? (payload.typing === true ? 'typing' : null));
    })
    .on('presence', { event: 'sync' }, () => {
      if(!channel)return;
      const state = channel?.presenceState<RoomPeer>() ?? {};
      const peers=partnerId?state[partnerId]??[]:[];
      onHere(peers.length>0);
      if(!peers.length)onActivity(null);
      peerHeart=allowsHeart(peers);
      onHeartReady(peerHeart);
      onSpark(peers.map(p=>p.spark).find(validSpark)??null);
    })
    .subscribe(async (status) => {
      if(!channel)return;
      if (status === 'SUBSCRIBED') {
        joined = true;
        if (mine.visible) await announce().catch(() => undefined);
      } else {
        // Sin conexión no se sabe qué hace la pareja: al volver se pide de nuevo
        joined = false;
        empty();
      }
    });
  return {
    spark: async (value) => {
      if (!value) mySpark = null;
      if (!mine.visible || !joined || !channel) return false;
      mySpark = value;
      const ok = await announce().then((r) => r === 'ok', () => false);
      if (!ok && mySpark === value) mySpark = null;
      return ok;
    },
    heart: async () => {
      if (!channel || !joined || !mine.visible || !mine.heart || !peerHeart || !heartOut()) return false;
      try {
        return (await channel.send({ type: 'broadcast', event: 'heart', payload: { uid } })) === 'ok';
      } catch {
        return false;
      }
    },
    allow: (next) => {
      if (mine.visible === next.visible && mine.heart === next.heart) return;
      mine = next;
      if (!mine.visible) mySpark = null;
      if (!joined || !channel) return;
      if (mine.visible) void announce().catch(() => undefined);
      else void channel.untrack().catch(() => undefined);
    },
    signal: (activity) => {
      if (!mine.visible && activity) return;
      const typing=activity==="typing"||activity==="reply";
      if (!channel || !joined) return;
      void channel.send({ type: 'broadcast', event: 'typing', payload: { uid, typing, activity } }).catch(() => undefined);
    },
    leave: async () => {
      if (!channel) return;
      const c = channel;
      channel = null;
      if (joined) void c.send({ type: 'broadcast', event: 'typing', payload: { uid, typing: false } }).catch(() => undefined);
      void c.untrack().catch(() => undefined);
      return supabase.removeChannel(c);
    },
  };
}

/**
 * Contador de no leídos para Inicio y, de paso, confirmación de "entregado":
 * cuando este teléfono descarga el último mensaje de la pareja lo marca como recibido.
 */
export function subscribeUnread(coupleId: string, uid: string, onCount: (n: number) => void): Unsubscribe {
  let alive = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastDelivered = 0;
  const load = async () => {
    try {
      const [count, latest] = await Promise.all([fetchUnreadCount(), latestPartnerMessageAt(coupleId, uid)]);
      if (!alive) return;
      onCount(count);
      if (latest && latest > lastDelivered) {
        lastDelivered = latest;
        await markChat(latest, null);
      }
    } catch (e) {
      console.warn('[Nosotros] no leídos del chat:', (e as Error).message);
    }
  };
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(load, 250);
  };
  const unsubscribe = subscribeChat(coupleId, {
    onMessage: schedule,
    onReadState: (s) => {
      // Solo mis propias marcas cambian mi contador
      if (s.userId === uid) schedule();
    },
    onConnected: schedule,
  });
  return () => {
    alive = false;
    if (timer) clearTimeout(timer);
    unsubscribe();
  };
}
