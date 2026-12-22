import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { cloudinaryEnabled, deleteImage, uploadImageFromDataUri, withTimeout } from '../config/cloudinary';
import { getMood } from '../constants/moods';
import { ARRIVED_MESSAGE, OUTSIDE_ACK_MESSAGE, OUTSIDE_MAX_ATTEMPTS, OUTSIDE_MESSAGE } from '../constants/pokes';
import type {
  CalendarEvent,
  CalendarEventInput,
  CoupleDoc,
  InstantPhoto,
  MoodHistoryEntry,
  MoodKey,
  Poke,
  PokeType,
  UserDoc,
} from '../types';
import { firstName } from '../utils/format';
import { AppState } from 'react-native';
import { retryDelay } from './backoff';
import { onBackOnline } from './network';
import { parseNotificationPrivacy, redactNotification } from './notificationPrivacy';
import { parseCaptureProtection, type CaptureProtection } from './appLockLogic';
import { ts } from '../utils/ts';
import { CATEGORY_OUTSIDE, type PushResult, sendDataPush, sendPushNotification } from './notifications';
import { readRow, saveRow } from './profileCache';
import { supabase } from './supabase';

export type Unsubscribe = () => void;
type ErrorHandler = (error: Error) => void;
type Row = Record<string, any>;

const logError = (scope: string): ErrorHandler => (error) => console.warn(`[Nosotros] ${scope}:`, error.message);

/** Lanza el error de Supabase como Error normal (con mensaje en español si viene de nuestras funciones). */
function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

/** Aplica la privacidad de notificaciones que eligió quien recibe */
function withPrivacy<T extends { title: string; body: string }>(
  receiver: UserDoc | null | undefined,
  sender: UserDoc,
  payload: T,
): T {
  return { ...payload, ...redactNotification(payload, receiver?.notificationPrivacy, firstName(sender.displayName)) };
}

// ─── Filas → tipos de la app ────────────────────────────────────────────────

const toUser = (r: Row): UserDoc => ({
  uid: r.id,
  displayName: r.display_name,
  email: r.email,
  photoURL: r.photo_url,
  coupleId: r.couple_id,
  avatarId: r.avatar_id,
  currentMood: r.current_mood,
  moodText: r.mood_text,
  moodUpdatedAt: ts(r.mood_updated_at),
  pushToken: r.push_token,
  notificationPrivacy: parseNotificationPrivacy(r.notification_privacy),
  captureProtection: parseCaptureProtection(r.capture_protection),
  // null = nunca lo ha marcado (la app lo inicializa); se expone como undefined
  seenPokesAt: r.seen_pokes_at ? ts(r.seen_pokes_at) : undefined,
  seenPhotosAt: r.seen_photos_at ? ts(r.seen_photos_at) : undefined,
});

const toCouple = (r: Row): CoupleDoc => ({
  coupleId: r.id,
  inviteCode: r.invite_code ?? '',
  user1Id: r.user1_id,
  user2Id: r.user2_id,
  anniversaryDate: ts(r.anniversary_date),
  importedAt: ts(r.imported_at),
  createdAt: ts(r.created_at),
});

const toMood = (r: Row): MoodHistoryEntry => ({
  id: r.id,
  userId: r.user_id,
  mood: r.mood,
  text: r.text,
  createdAt: ts(r.created_at),
});

const toEvent = (r: Row): CalendarEvent => ({
  id: r.id,
  createdBy: r.created_by,
  category: r.category,
  title: r.title,
  date: r.date,
  notes: r.notes,
  reminder: r.reminder,
  time: r.time,
  createdAt: ts(r.created_at),
});

const toPhoto = (r: Row): InstantPhoto => ({
  id: r.id,
  senderId: r.sender_id,
  imageUrl: r.image_url,
  imageWidth: r.image_width ?? undefined,
  imageHeight: r.image_height ?? undefined,
  publicId: r.public_id ?? undefined,
  deleteToken: r.delete_token,
  caption: r.caption,
  reactions: r.reactions ?? {},
  createdAt: ts(r.created_at),
});

const toPoke = (r: Row): Poke => ({
  id: r.id,
  senderId: r.sender_id,
  receiverId: r.receiver_id,
  type: r.type,
  message: r.message,
  createdAt: ts(r.created_at),
});

// ─── Tiempo real ────────────────────────────────────────────────────────────

let channelSeq = 0;

/**
 * Carga los datos y los vuelve a cargar cada vez que cambia algo en la tabla
 * (y al reconectar). Supabase no cobra por lectura, así que recargar es lo
 * más simple y nunca deja la pantalla desincronizada.
 */
function live<T>(
  table: string,
  filter: string,
  load: () => Promise<T>,
  onData: (data: T) => void,
  onError: ErrorHandler,
  /** Copia del teléfono: se muestra enseguida y la reemplaza lo que llegue del servidor */
  saved?: () => Promise<T | null>,
): Unsubscribe {
  let alive = true;
  let fresh = false;
  if (saved)
    void saved().then((data) => {
      if (alive && !fresh && data) onData(data);
    });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let again = false;
  let failures = 0;

  const run = async () => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      const data = await load();
      if (!alive) return;
      fresh = true;
      failures = 0;
      onData(data);
    } catch (e) {
      if (!alive) return;
      onError(e as Error);
      // Antes solo se volvía a pedir si el canal en vivo se reconectaba
      failures += 1;
      if (alive && AppState.currentState === 'active') schedule(retryDelay(failures));
    } finally {
      running = false;
      if (again && alive) {
        again = false;
        void run();
      }
    }
  };
  const schedule = (ms = 120) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(run, ms);
  };
  const offOnline = onBackOnline(() => failures && schedule());

  channelSeq += 1;
  const channel = supabase
    .channel(`${table}-${channelSeq}`)
    .on('postgres_changes', { event: '*', schema: 'public', table, filter }, () => schedule())
    .subscribe((status) => {
      // Al (re)conectar puede que nos hayamos perdido cambios
      if (status === 'SUBSCRIBED') schedule();
    });
  void run();

  return () => {
    alive = false;
    offOnline();
    if (timer) clearTimeout(timer);
    void supabase.removeChannel(channel);
  };
}

// ─── Usuarios ───────────────────────────────────────────────────────────────

async function profileRow(uid: string): Promise<Row | null> {
  return check(await supabase.from('profiles').select('*').eq('id', uid).maybeSingle());
}
export async function getProfile(uid: string): Promise<UserDoc | null> {
  const data = await profileRow(uid);
  return data ? toUser(data) : null;
}

export function subscribeUser(
  uid: string,
  onData: (user: UserDoc | null) => void,
  onError: ErrorHandler = logError('usuario'),
): Unsubscribe {
  let alive = true;
  const stop = live(
    'profiles',
    `id=eq.${uid}`,
    async () => {
      const row = await profileRow(uid);
      if (alive) saveRow('profiles', row, uid);
      return row ? toUser(row) : null;
    },
    onData,
    onError,
    async () => {
      const row = await readRow('profiles', uid);
      return row ? toUser(row) : null;
    },
  );
  return () => {
    alive = false;
    stop();
  };
}

const savedTokens = new Map<string, string>();

/** Guarda el token de push solo si cambió. */
export async function savePushToken(uid: string, token: string): Promise<void> {
  if (savedTokens.get(uid) === token) return;
  check(await supabase.from('profiles').update({ push_token: token }).eq('id', uid));
  savedTokens.set(uid, token);
}

/** Marca como vistos los toques o las fotos (para quitar el punto de no leído). */
export async function markSeen(uid: string, what: 'pokes' | 'photos'): Promise<void> {
  const column = what === 'pokes' ? 'seen_pokes_at' : 'seen_photos_at';
  check(await supabase.from('profiles').update({ [column]: new Date().toISOString() }).eq('id', uid));
}

export async function updateAvatar(uid: string, avatarId: string): Promise<void> {
  check(await supabase.from('profiles').update({ avatar_id: avatarId }).eq('id', uid));
}

/** Qué muestran las notificaciones que recibe esta persona (lo respetan el servidor y la app de su pareja) */
/** Guarda en el perfil la protección de capturas para que la pareja también la aplique */
export async function updateCaptureProtection(uid: string, level: CaptureProtection): Promise<void> {
  const res = await supabase.from('profiles').update({ capture_protection: level }).eq('id', uid);
  if (res.error) throw new Error(res.error.message);
}

export async function updateNotificationPrivacy(uid: string, level: 'full' | 'sender' | 'generic'): Promise<void> {
  const res = await supabase.from('profiles').update({ notification_privacy: level }).eq('id', uid);
  if (res.error && /notification_privacy/.test(res.error.message)) {
    throw new Error('El servidor todavía no tiene esta opción. Falta aplicar la actualización de la base de datos.');
  }
  check(res);
}

// ─── Pareja y vinculación ───────────────────────────────────────────────────

export function subscribeCouple(
  coupleId: string,
  onData: (couple: CoupleDoc | null) => void,
  onError: ErrorHandler = logError('pareja'),
): Unsubscribe {
  let alive = true;
  const stop = live(
    'couples',
    `id=eq.${coupleId}`,
    async () => {
      const data = check(await supabase.from('couples').select('*').eq('id', coupleId).maybeSingle());
      if (alive) saveRow('couples', data, coupleId);
      return data ? toCouple(data) : null;
    },
    onData,
    onError,
    async () => {
      const row = await readRow('couples', coupleId);
      return row ? toCouple(row) : null;
    },
  );
  return () => {
    alive = false;
    stop();
  };
}

/** Devuelve mi código de invitación (lo crea si no hay). */
export async function getOrCreatePendingCouple(): Promise<string> {
  const data = check(await supabase.rpc('get_or_create_pending_couple')) as Row;
  return data.invite_code as string;
}

/** Se une a la pareja dueña del código. Los dos perfiles quedan vinculados al instante. */
export async function linkWithCode(_uid: string, rawCode: string): Promise<string> {
  return check(await supabase.rpc('link_with_code', { code: rawCode })) as string;
}

/** Desvincula y borra TODO lo compartido (ánimos, calendario, fotos, toques). */
export async function unlinkCouple(_uid: string, _coupleId: string): Promise<void> {
  check(await supabase.rpc('unlink_couple'));
}

/** Borra la cuenta (y la pareja con sus datos, si la hay). */
export async function deleteMyAccount(): Promise<void> {
  check(await supabase.rpc('delete_my_account'));
}

export async function updateAnniversary(coupleId: string, date: Date): Promise<void> {
  check(await supabase.from('couples').update({ anniversary_date: date.toISOString() }).eq('id', coupleId));
}

export async function completeSetup(uid: string, coupleId: string, avatarId: string, anniversary: Date): Promise<void> {
  await Promise.all([updateAvatar(uid, avatarId), updateAnniversary(coupleId, anniversary)]);
}

// ─── Estado de ánimo ────────────────────────────────────────────────────────

export async function updateMood(params: {
  user: UserDoc;
  coupleId: string;
  partner: UserDoc | null;
  mood: MoodKey;
  text: string;
}): Promise<void> {
  const { user, coupleId, partner, mood } = params;
  const text = params.text.trim();
  const unchanged = user.currentMood === mood && (user.moodText ?? '') === text;
  const [profile, history] = await Promise.all([
    supabase
      .from('profiles')
      .update({ current_mood: mood, mood_text: text, mood_updated_at: new Date().toISOString() })
      .eq('id', user.uid),
    supabase.from('mood_history').insert({ couple_id: coupleId, user_id: user.uid, mood, text }),
  ]);
  check(profile);
  check(history);

  // Si no cambió nada, no molestamos a la pareja con otro aviso
  if (unchanged) return;
  const def = getMood(mood);
  void sendPushNotification(partner?.pushToken, withPrivacy(partner, user, {
    title: `${def.emoji} ${firstName(user.displayName)} ${def.phrase}`,
    body: text ? `“${text}”` : 'Toca para mandarle algo bonito 💌',
    data: { kind: 'mood' },
  }));
}

export function subscribeMoodHistorySince(
  coupleId: string,
  since: Date,
  onData: (entries: MoodHistoryEntry[]) => void,
  onError: ErrorHandler = logError('historial de ánimo'),
): Unsubscribe {
  return live(
    'mood_history',
    `couple_id=eq.${coupleId}`,
    async () => {
      const data = check(
        await supabase
          .from('mood_history')
          .select('*')
          .eq('couple_id', coupleId)
          .gte('created_at', since.toISOString())
          .order('created_at', { ascending: false })
          .limit(500),
      );
      return (data ?? []).map(toMood);
    },
    onData,
    onError,
  );
}

// ─── Calendario ─────────────────────────────────────────────────────────────

const eventFields = (input: CalendarEventInput) => ({
  category: input.category,
  title: input.title.trim(),
  date: input.date,
  notes: input.notes.trim(),
  reminder: !!input.reminder,
  time: input.time ?? '',
});

export async function addCalendarEvent(coupleId: string, uid: string, input: CalendarEventInput): Promise<void> {
  check(await supabase.from('calendar_events').insert({ couple_id: coupleId, created_by: uid, ...eventFields(input) }));
}

export async function updateCalendarEvent(coupleId: string, eventId: string, input: CalendarEventInput): Promise<void> {
  check(await supabase.from('calendar_events').update(eventFields(input)).eq('id', eventId).eq('couple_id', coupleId));
}

export async function deleteCalendarEvent(coupleId: string, eventId: string): Promise<void> {
  check(await supabase.from('calendar_events').delete().eq('id', eventId).eq('couple_id', coupleId));
}

export function subscribeEventsBetween(
  coupleId: string,
  startISO: string,
  endISO: string,
  onData: (events: CalendarEvent[]) => void,
  onError: ErrorHandler = logError('eventos'),
): Unsubscribe {
  return live(
    'calendar_events',
    `couple_id=eq.${coupleId}`,
    async () => {
      const data = check(
        await supabase
          .from('calendar_events')
          .select('*')
          .eq('couple_id', coupleId)
          .gte('date', startISO)
          .lte('date', endISO)
          .order('date', { ascending: true }),
      );
      return (data ?? []).map(toEvent);
    },
    onData,
    onError,
  );
}

export function subscribeUpcomingEvents(
  coupleId: string,
  fromISO: string,
  onData: (events: CalendarEvent[]) => void,
  onError: ErrorHandler = logError('próximos eventos'),
): Unsubscribe {
  return live(
    'calendar_events',
    `couple_id=eq.${coupleId}`,
    async () => {
      const data = check(
        await supabase
          .from('calendar_events')
          .select('*')
          .eq('couple_id', coupleId)
          .gte('date', fromISO)
          .order('date', { ascending: true })
          .limit(25),
      );
      return (data ?? []).map(toEvent);
    },
    onData,
    onError,
  );
}

// ─── Fotos instantáneas ─────────────────────────────────────────────────────

export async function uploadInstantPhoto(params: {
  coupleId: string;
  sender: UserDoc;
  partner: UserDoc | null;
  localUri: string;
  caption: string;
}): Promise<void> {
  const { coupleId, sender, partner, localUri } = params;
  const caption = params.caption.trim().slice(0, 120);
  if (!cloudinaryEnabled()) throw new Error('Las fotos no están configuradas.');

  // 1600 px y calidad 0.8: ~250-450 KB, de sobra para un teléfono
  const prepared = await manipulateAsync(localUri, [{ resize: { width: 1600 } }], {
    compress: 0.8,
    format: SaveFormat.JPEG,
    base64: true,
  });
  if (!prepared.base64) throw new Error('No se pudo preparar la foto.');
  const image = await uploadImageFromDataUri(`data:image/jpeg;base64,${prepared.base64}`);

  const res = await withTimeout(
    Promise.resolve(
      supabase.from('instant_photos').insert({
        couple_id: coupleId,
        sender_id: sender.uid,
        image_url: image.url,
        image_width: image.width,
        image_height: image.height,
        public_id: image.publicId,
        delete_token: image.deleteToken,
        caption,
      }),
    ),
    30_000,
    'No se pudo guardar la foto: la conexión está muy lenta. Inténtalo de nuevo.',
  );
  check(res);

  // El aviso a la pareja no debe dejar la pantalla esperando
  void sendPushNotification(partner?.pushToken, withPrivacy(partner, sender, {
    title: `📸 ${firstName(sender.displayName)} te mandó una foto`,
    body: caption ? `“${caption}”` : 'Toca para verla',
    data: { kind: 'photo' },
  }));
}

export async function deleteInstantPhoto(coupleId: string, photo: InstantPhoto): Promise<void> {
  if (photo.deleteToken && cloudinaryEnabled()) {
    // Si falla en Cloudinary (el token caduca), igual quitamos la foto de la app
    await deleteImage(photo.deleteToken).catch(() => undefined);
  }
  check(await supabase.from('instant_photos').delete().eq('id', photo.id).eq('couple_id', coupleId));
}

/** Ya no aplica: en Supabase solo hay fotos de Cloudinary. Se deja por compatibilidad. */
export async function migrateBase64Photos(_coupleId: string): Promise<number> {
  return 0;
}

export const PHOTOS_PAGE = 30;

export function subscribePhotos(
  coupleId: string,
  onData: (photos: InstantPhoto[]) => void,
  onError: ErrorHandler = logError('fotos'),
  max = PHOTOS_PAGE,
): Unsubscribe {
  return live(
    'instant_photos',
    `couple_id=eq.${coupleId}`,
    async () => {
      const data = check(
        await supabase
          .from('instant_photos')
          .select('*')
          .eq('couple_id', coupleId)
          .order('created_at', { ascending: false })
          .limit(max),
      );
      return (data ?? []).map(toPhoto);
    },
    onData,
    onError,
  );
}

/** Fotos llegadas después de `sinceMs` (para el contador de no leídas). */
export function subscribePhotosSince(
  coupleId: string,
  sinceMs: number,
  onData: (photos: InstantPhoto[]) => void,
  onError: ErrorHandler = logError('fotos nuevas'),
): Unsubscribe {
  return live(
    'instant_photos',
    `couple_id=eq.${coupleId}`,
    async () => {
      const data = check(
        await supabase
          .from('instant_photos')
          .select('*')
          .eq('couple_id', coupleId)
          .gt('created_at', new Date(sinceMs).toISOString())
          .order('created_at', { ascending: false })
          .limit(10),
      );
      return (data ?? []).map(toPhoto);
    },
    onData,
    onError,
  );
}

export const REACTIONS = ['❤️', '😂', '😍', '🥺', '🔥'] as const;

/** Pone, cambia o quita (mismo emoji) mi reacción a una foto. */
export async function togglePhotoReaction(params: {
  coupleId: string;
  photo: InstantPhoto;
  user: UserDoc;
  partner: UserDoc | null;
  emoji: string;
}): Promise<void> {
  const { photo, user, partner, emoji } = params;
  const removing = (photo.reactions ?? {})[user.uid] === emoji;
  check(await supabase.rpc('toggle_reaction', { photo_id: photo.id, emoji }));

  if (!removing && photo.senderId !== user.uid) {
    void sendPushNotification(partner?.pushToken, withPrivacy(partner, user, {
      title: `${emoji} ${firstName(user.displayName)} reaccionó a tu foto`,
      body: photo.caption ? `“${photo.caption}”` : 'Toca para verla',
      data: { kind: 'photo', action: 'reaction' },
    }));
  }
}

// ─── Toques (pokes) ─────────────────────────────────────────────────────────

export async function sendPoke(params: {
  coupleId: string;
  sender: UserDoc;
  receiver: UserDoc;
  type: PokeType;
  message: string;
}): Promise<void> {
  const { coupleId, sender, receiver, type } = params;
  const message = params.message.trim();
  check(
    await supabase
      .from('pokes')
      .insert({ couple_id: coupleId, sender_id: sender.uid, receiver_id: receiver.uid, type, message }),
  );
  const name = firstName(sender.displayName);
  if (message === OUTSIDE_ACK_MESSAGE) {
    void sendPushNotification(receiver.pushToken, withPrivacy(receiver, sender, {
      title: `🏃 ${name} ya va a abrirte`,
      body: 'Vio tu aviso de que estás afuera 💕',
      data: { kind: 'poke', type },
      channel: 'buzz',
    }));
    return;
  }
  const arrived = message === ARRIVED_MESSAGE;
  void sendPushNotification(receiver.pushToken, withPrivacy(receiver, sender, {
    title: arrived ? `🏠 ${name} llegó a casa` : type === 'buzz' ? `⚡ ${name} te mandó un zumbido` : `💌 ${name} te mandó un toque`,
    body: arrived ? '¡Ya está en casa, sana y salva! 💕' : message,
    data: { kind: 'poke', type },
    channel: arrived ? 'arrived' : type === 'buzz' ? 'buzz' : 'default',
  }));
}

/** "Llegué a casa": toque con vibración larga e intensa en el teléfono de la pareja. */
export function sendArrivedHome(params: { coupleId: string; sender: UserDoc; receiver: UserDoc }): Promise<void> {
  return sendPoke({ ...params, type: 'buzz', message: ARRIVED_MESSAGE });
}

/** Push de "estoy afuera": suena como alarma y trae el botón "¡Ya voy!". */
async function outsidePush(sender: UserDoc, receiver: UserDoc, attempt: number): Promise<PushResult> {
  const name = firstName(sender.displayName);
  const title = attempt > 1 ? `🚪 ${name} sigue afuera esperando (${attempt}/${OUTSIDE_MAX_ATTEMPTS})` : `🚪 ${name} está afuera`;
  const body = 'Te está esperando en la puerta. Abre la app y toca "¡Ya voy!" 🏃';
  // 1. Despierta su app para que suene como despertador (aunque esté en silencio)
  const shown = redactNotification({ title, body }, receiver.notificationPrivacy, name);
  const wake = await sendDataPush(receiver.pushToken, { kind: 'outside', attempt, title: shown.title, body: shown.body });
  // 2. Notificación normal, por si su app es una versión sin la alarma nativa
  const visible = await sendPushNotification(receiver.pushToken, {
    title: shown.title,
    body: shown.body,
    data: { kind: 'outside', attempt },
    channel: 'outside',
    categoryId: CATEGORY_OUTSIDE,
  });
  return visible.ok ? visible : wake;
}

/**
 * "Estoy afuera": guarda el aviso (así la pareja lo ve al abrir la app) y le
 * manda la alarma. Falla si su teléfono no puede recibir notificaciones.
 */
export async function sendOutside(params: { coupleId: string; sender: UserDoc; receiver: UserDoc }): Promise<PushResult> {
  const { coupleId, sender, receiver } = params;
  check(
    await supabase
      .from('pokes')
      .insert({ couple_id: coupleId, sender_id: sender.uid, receiver_id: receiver.uid, type: 'buzz', message: OUTSIDE_MESSAGE }),
  );
  return outsidePush(sender, receiver, 1);
}

/** Repite solo la alarma (sin guardar otro toque en el historial). */
export function repeatOutside(sender: UserDoc, receiver: UserDoc, attempt: number): Promise<PushResult> {
  return outsidePush(sender, receiver, attempt);
}

/** Escucha los últimos toques. `added` trae los recién llegados (vacío en la primera carga). */
export function subscribePokes(
  coupleId: string,
  onData: (all: Poke[], added: Poke[], isInitial: boolean) => void,
  onError: ErrorHandler = logError('toques'),
): Unsubscribe {
  let known: Set<string> | null = null;
  return live(
    'pokes',
    `couple_id=eq.${coupleId}`,
    async () => {
      const data = check(
        await supabase
          .from('pokes')
          .select('*')
          .eq('couple_id', coupleId)
          .order('created_at', { ascending: false })
          .limit(30),
      );
      return (data ?? []).map(toPoke);
    },
    (all) => {
      const first = known === null;
      const prev = known ?? new Set<string>();
      const added = first ? [] : all.filter((p) => !prev.has(p.id));
      known = new Set(all.map((p) => p.id));
      onData(all, added, first);
    },
    onError,
  );
}

// ─── Avisos a la pareja ─────────────────────────────────────────────────────

export type ActivityKind = 'event_added' | 'event_edited' | 'event_deleted' | 'anniversary' | 'avatar';

/** Push al teléfono de la pareja por cualquier acción hecha en la app. */
export function notifyPartner(params: {
  sender: UserDoc;
  partner: UserDoc | null;
  kind: ActivityKind;
  emoji: string;
  title: string;
  body: string;
}): Promise<PushResult> {
  const { sender, partner, kind, emoji, title, body } = params;
  return sendPushNotification(partner?.pushToken, withPrivacy(partner, sender, {
    title: `${emoji} ${firstName(sender.displayName)} ${title}`,
    body,
    data: { kind },
  }));
}

/** Avisa de las fotos/eventos nuevos (no los que ya estaban al abrir la app). */
export function subscribeNewDocs<T extends { id: string }>(
  coupleId: string,
  collectionName: 'instant_photos' | 'calendar_events',
  onAdded: (added: T[]) => void,
  onError: ErrorHandler = logError(collectionName),
): Unsubscribe {
  const mapper = (collectionName === 'instant_photos' ? toPhoto : toEvent) as unknown as (r: Row) => T;
  let known: Set<string> | null = null;
  return live(
    collectionName,
    `couple_id=eq.${coupleId}`,
    async () => {
      // Margen de 5 min por si el reloj del teléfono va adelantado
      const data = check(
        await supabase
          .from(collectionName)
          .select('*')
          .eq('couple_id', coupleId)
          .gt('created_at', new Date(Date.now() - 5 * 60_000).toISOString())
          .order('created_at', { ascending: false })
          .limit(5),
      );
      return (data ?? []).map(mapper);
    },
    (rows) => {
      const first = known === null;
      const prev = known ?? new Set<string>();
      known = new Set([...prev, ...rows.map((r) => r.id)]);
      if (first) return;
      const added = rows.filter((r) => !prev.has(r.id));
      if (added.length) onAdded(added);
    },
    onError,
  );
}
