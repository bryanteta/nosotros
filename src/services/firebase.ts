import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  type Auth,
  type User,
  deleteUser,
  getAuth,
  getReactNativePersistence,
  initializeAuth,
} from 'firebase/auth';
import {
  type DocumentData,
  type QueryDocumentSnapshot,
  type Unsubscribe,
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { cloudinaryEnabled, deleteImage, uploadImageFromDataUri, withTimeout } from '../config/cloudinary';
import { firebaseConfig } from '../config/firebaseConfig';
import { getMood } from '../constants/moods';
import { ARRIVED_MESSAGE } from '../constants/pokes';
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
import { firstName, generateInviteCode, normalizeInviteCode } from '../utils/format';
import { type PushResult, sendPushNotification } from './notifications';

// ─── Inicialización ─────────────────────────────────────────────────────────

export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

function createAuth(): Auth {
  try {
    return initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) });
  } catch {
    // Fast Refresh: Auth ya estaba inicializado
    return getAuth(app);
  }
}

export const auth = createAuth();
export const db = getFirestore(app);

// ─── Helpers ────────────────────────────────────────────────────────────────

const userRef = (uid: string) => doc(db, 'users', uid);
const coupleRef = (coupleId: string) => doc(db, 'couples', coupleId);
const couplesCol = () => collection(db, 'couples');
const subCol = (coupleId: string, name: string) => collection(db, 'couples', coupleId, name);

function mapDoc<T>(d: QueryDocumentSnapshot<DocumentData>): T {
  return { id: d.id, ...d.data({ serverTimestamps: 'estimate' }) } as T;
}

type ErrorHandler = (error: Error) => void;
const logError = (scope: string): ErrorHandler => (error) => console.warn(`[Nosotros] ${scope}:`, error.message);

// ─── Usuarios ───────────────────────────────────────────────────────────────

export async function ensureUserDoc(user: User): Promise<void> {
  const r = userRef(user.uid);
  const snap = await getDoc(r);
  const base = {
    uid: user.uid,
    displayName: user.displayName ?? 'Sin nombre',
    email: user.email ?? '',
    photoURL: user.photoURL ?? '',
  };
  if (!snap.exists()) {
    await setDoc(r, {
      ...base,
      coupleId: null,
      avatarId: '',
      currentMood: 'happy',
      moodText: '',
      moodUpdatedAt: null,
      pushToken: '',
    });
  } else {
    // Solo si cambió algo, y sin esperar: si Firestore no acepta escrituras
    // (p. ej. cuota agotada) la app no debe quedarse en la pantalla de inicio.
    const old = snap.data();
    const changed = (Object.keys(base) as (keyof typeof base)[]).some((k) => old[k] !== base[k]);
    if (changed) updateDoc(r, base).catch((e: Error) => console.warn('[Nosotros] perfil:', e.message));
  }
}

export function subscribeUser(
  uid: string,
  onData: (user: UserDoc | null) => void,
  onError: ErrorHandler = logError('usuario'),
): Unsubscribe {
  return onSnapshot(
    userRef(uid),
    (snap) => onData(snap.exists() ? (snap.data({ serverTimestamps: 'estimate' }) as UserDoc) : null),
    onError,
  );
}

const savedTokens = new Map<string, string>();

/** Guarda el token de push solo si cambió (evita escrituras repetidas). */
export async function savePushToken(uid: string, token: string): Promise<void> {
  if (savedTokens.get(uid) === token) return;
  await updateDoc(userRef(uid), { pushToken: token });
  savedTokens.set(uid, token);
}

/** Marca como vistos los toques o las fotos (para quitar el punto de no leído). */
export function markSeen(uid: string, what: 'pokes' | 'photos'): Promise<void> {
  return updateDoc(userRef(uid), { [what === 'pokes' ? 'seenPokesAt' : 'seenPhotosAt']: serverTimestamp() });
}

export function updateAvatar(uid: string, avatarId: string): Promise<void> {
  return updateDoc(userRef(uid), { avatarId });
}

// ─── Pareja y vinculación ───────────────────────────────────────────────────

export function subscribeCouple(
  coupleId: string,
  onData: (couple: CoupleDoc | null) => void,
  onError: ErrorHandler = logError('pareja'),
): Unsubscribe {
  return onSnapshot(
    coupleRef(coupleId),
    (snap) => onData(snap.exists() ? (snap.data({ serverTimestamps: 'estimate' }) as CoupleDoc) : null),
    onError,
  );
}

const inviteRef = (code: string) => doc(db, 'invite_codes', code);

async function uniqueInviteCode(): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const code = generateInviteCode();
    const clash = await getDoc(inviteRef(code));
    if (!clash.exists()) return code;
  }
  throw new Error('No se pudo generar un código único. Inténtalo de nuevo.');
}

/** Devuelve (o crea) el documento de pareja "pendiente" del usuario con su código de invitación. */
export async function getOrCreatePendingCouple(uid: string): Promise<string> {
  const existing = await getDocs(
    query(couplesCol(), where('user1Id', '==', uid), where('user2Id', '==', null)),
  );
  for (const d of existing.docs) {
    const code = d.data().inviteCode as string;
    // Códigos viejos (6 letras, sin entrada en invite_codes) ya no sirven: se reemplazan
    if (code?.length === 8 && (await getDoc(inviteRef(code))).exists()) return d.id;
    await deleteDoc(d.ref).catch(() => undefined);
  }

  const code = await uniqueInviteCode();
  const r = doc(couplesCol());
  const batch = writeBatch(db);
  batch.set(r, {
    coupleId: r.id,
    inviteCode: code,
    user1Id: uid,
    user2Id: null,
    anniversaryDate: null,
    createdAt: serverTimestamp(),
  });
  batch.set(inviteRef(code), { code, coupleId: r.id, createdBy: uid, createdAt: serverTimestamp() });
  await batch.commit();
  return r.id;
}

/** Se une a la pareja dueña del código. La otra persona se entera en tiempo real. */
export async function linkWithCode(uid: string, rawCode: string): Promise<string> {
  const code = normalizeInviteCode(rawCode);
  if (code.length !== 8) throw new Error('El código debe tener 8 caracteres.');

  const codeSnap = await getDoc(inviteRef(code));
  if (!codeSnap.exists()) throw new Error('No encontramos ese código o ya fue usado.');
  const coupleId = codeSnap.data().coupleId as string;
  const target = coupleRef(coupleId);

  await runTransaction(db, async (tx) => {
    const fresh = await tx.get(target);
    if (!fresh.exists() || fresh.data().user2Id) throw new Error('Este código ya fue usado.');
    if (fresh.data().user1Id === uid) throw new Error('Ese es tu propio código. Compártelo con tu pareja.');
    tx.update(target, { user2Id: uid });
    tx.update(userRef(uid), { coupleId });
    tx.delete(inviteRef(code));
  });

  // Limpia mi pareja pendiente y su código, que ya no se usarán.
  const mine = await getDocs(query(couplesCol(), where('user1Id', '==', uid), where('user2Id', '==', null)));
  for (const d of mine.docs) {
    const own = d.data().inviteCode as string | undefined;
    if (own) await deleteDoc(inviteRef(own)).catch(() => undefined);
    await deleteDoc(d.ref).catch(() => undefined);
  }
  return coupleId;
}

/** Quien creó el código confirma la vinculación al ver que su pareja se unió. */
export function claimCouple(uid: string, coupleId: string): Promise<void> {
  return updateDoc(userRef(uid), { coupleId });
}

export function clearCoupleId(uid: string): Promise<void> {
  return updateDoc(userRef(uid), { coupleId: null });
}

async function deleteCollection(coupleId: string, name: string): Promise<void> {
  const snap = await getDocs(subCol(coupleId, name));
  // Un batch admite 500 operaciones
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = writeBatch(db);
    snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }
}

/**
 * Desvincula y borra TODO lo compartido (ánimos, calendario, fotos, toques).
 * Firestore no borra subcolecciones solo, así que se hace aquí.
 */
export async function unlinkCouple(uid: string, coupleId: string): Promise<void> {
  await Promise.all(
    ['mood_history', 'calendar_events', 'instant_photos', 'pokes'].map((name) => deleteCollection(coupleId, name)),
  );
  const batch = writeBatch(db);
  batch.update(userRef(uid), { coupleId: null });
  batch.delete(coupleRef(coupleId));
  await batch.commit();
}

/** Borra el perfil y la cuenta. Hay que desvincularse antes. */
export async function deleteMyAccount(user: User): Promise<void> {
  const snap = await getDoc(userRef(user.uid));
  if (snap.data()?.coupleId) throw new Error('Primero desvincúlate de tu pareja.');
  // Por si dejó un código de invitación pendiente
  const pending = await getDocs(query(couplesCol(), where('user1Id', '==', user.uid), where('user2Id', '==', null)));
  for (const d of pending.docs) {
    const code = d.data().inviteCode as string | undefined;
    if (code) await deleteDoc(inviteRef(code)).catch(() => undefined);
    await deleteDoc(d.ref).catch(() => undefined);
  }
  await deleteDoc(userRef(user.uid));
  await deleteUser(user); // puede lanzar auth/requires-recent-login
}

export function updateAnniversary(coupleId: string, date: Date): Promise<void> {
  return updateDoc(coupleRef(coupleId), { anniversaryDate: Timestamp.fromDate(date) });
}

export async function completeSetup(uid: string, coupleId: string, avatarId: string, anniversary: Date): Promise<void> {
  const batch = writeBatch(db);
  batch.update(userRef(uid), { avatarId });
  batch.update(coupleRef(coupleId), { anniversaryDate: Timestamp.fromDate(anniversary) });
  await batch.commit();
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
  const batch = writeBatch(db);
  batch.update(userRef(user.uid), { currentMood: mood, moodText: text, moodUpdatedAt: serverTimestamp() });
  batch.set(doc(subCol(coupleId, 'mood_history')), {
    userId: user.uid,
    mood,
    text,
    createdAt: serverTimestamp(),
  });
  await batch.commit();

  // Si no cambió nada, no molestamos a la pareja con otro aviso
  if (unchanged) return;
  const def = getMood(mood);
  await sendPushNotification(partner?.pushToken, {
    title: `${def.emoji} ${firstName(user.displayName)} ${def.phrase}`,
    body: text ? `“${text}”` : 'Toca para mandarle algo bonito 💌',
    data: { kind: 'mood' },
  });
}

export function subscribeMoodHistorySince(
  coupleId: string,
  since: Date,
  onData: (entries: MoodHistoryEntry[]) => void,
  onError: ErrorHandler = logError('historial de ánimo'),
): Unsubscribe {
  const q = query(
    subCol(coupleId, 'mood_history'),
    where('createdAt', '>=', Timestamp.fromDate(since)),
    orderBy('createdAt', 'desc'),
  );
  return onSnapshot(q, (snap) => onData(snap.docs.map((d) => mapDoc<MoodHistoryEntry>(d))), onError);
}

// ─── Calendario ─────────────────────────────────────────────────────────────

export async function addCalendarEvent(coupleId: string, uid: string, input: CalendarEventInput): Promise<void> {
  await addDoc(subCol(coupleId, 'calendar_events'), {
    createdBy: uid,
    category: input.category,
    title: input.title.trim(),
    date: input.date,
    notes: input.notes.trim(),
    reminder: !!input.reminder,
    time: input.time ?? '',
    createdAt: serverTimestamp(),
  });
}

export function updateCalendarEvent(coupleId: string, eventId: string, input: CalendarEventInput): Promise<void> {
  return updateDoc(doc(db, 'couples', coupleId, 'calendar_events', eventId), {
    category: input.category,
    title: input.title.trim(),
    date: input.date,
    notes: input.notes.trim(),
    reminder: !!input.reminder,
    time: input.time ?? '',
  });
}

export function deleteCalendarEvent(coupleId: string, eventId: string): Promise<void> {
  return deleteDoc(doc(db, 'couples', coupleId, 'calendar_events', eventId));
}

export function subscribeEventsBetween(
  coupleId: string,
  startISO: string,
  endISO: string,
  onData: (events: CalendarEvent[]) => void,
  onError: ErrorHandler = logError('eventos'),
): Unsubscribe {
  const q = query(
    subCol(coupleId, 'calendar_events'),
    where('date', '>=', startISO),
    where('date', '<=', endISO),
    orderBy('date', 'asc'),
  );
  return onSnapshot(q, (snap) => onData(snap.docs.map((d) => mapDoc<CalendarEvent>(d))), onError);
}

export function subscribeUpcomingEvents(
  coupleId: string,
  fromISO: string,
  onData: (events: CalendarEvent[]) => void,
  onError: ErrorHandler = logError('próximos eventos'),
): Unsubscribe {
  const q = query(
    subCol(coupleId, 'calendar_events'),
    where('date', '>=', fromISO),
    orderBy('date', 'asc'),
    limit(25),
  );
  return onSnapshot(q, (snap) => onData(snap.docs.map((d) => mapDoc<CalendarEvent>(d))), onError);
}

// ─── Fotos instantáneas ─────────────────────────────────────────────────────

/** Firestore admite hasta 1 MiB por documento; dejamos margen para los demás campos. */
const MAX_IMAGE_CHARS = 900_000;
const COMPRESSION_STEPS: { width: number; compress: number }[] = [
  { width: 720, compress: 0.5 },
  { width: 600, compress: 0.4 },
  { width: 480, compress: 0.35 },
];

/** Plan B (sin Cloudinary): foto comprimida como data URI dentro de Firestore. */
async function compressToDataUri(localUri: string): Promise<string> {
  for (const step of COMPRESSION_STEPS) {
    const result = await manipulateAsync(localUri, [{ resize: { width: step.width } }], {
      compress: step.compress,
      format: SaveFormat.JPEG,
      base64: true,
    });
    if (result.base64 && result.base64.length < MAX_IMAGE_CHARS) {
      return `data:image/jpeg;base64,${result.base64}`;
    }
  }
  throw new Error('La foto es demasiado grande. Prueba con otra.');
}

export async function uploadInstantPhoto(params: {
  coupleId: string;
  sender: UserDoc;
  partner: UserDoc | null;
  localUri: string;
  caption: string;
}): Promise<void> {
  const { coupleId, sender, partner, localUri } = params;
  const caption = params.caption.trim().slice(0, 120);

  let fields: Record<string, unknown> | null = null;
  if (cloudinaryEnabled()) {
    try {
      // 1600 px y calidad 0.8: ~250-450 KB, de sobra para un teléfono
      const prepared = await manipulateAsync(localUri, [{ resize: { width: 1600 } }], {
        compress: 0.8,
        format: SaveFormat.JPEG,
        base64: true,
      });
      if (!prepared.base64) throw new Error('No se pudo preparar la foto.');
      const image = await uploadImageFromDataUri(`data:image/jpeg;base64,${prepared.base64}`);
      fields = {
        imageUrl: image.url,
        imageWidth: image.width,
        imageHeight: image.height,
        publicId: image.publicId,
        deleteToken: image.deleteToken,
      };
    } catch (e) {
      // Si la nube falla, la foto igual se manda (comprimida dentro de Firestore)
      console.warn('[Nosotros] Cloudinary falló, uso el plan B:', (e as Error).message);
    }
  }
  if (!fields) fields = { imageUrl: await compressToDataUri(localUri) };

  await withTimeout(
    addDoc(subCol(coupleId, 'instant_photos'), {
      senderId: sender.uid,
      ...fields,
      caption,
      createdAt: serverTimestamp(),
    }),
    30_000,
    'No se pudo guardar la foto: la conexión está muy lenta. Inténtalo de nuevo.',
  );

  // El aviso a la pareja no debe dejar la pantalla esperando
  void sendPushNotification(partner?.pushToken, {
    title: `📸 ${firstName(sender.displayName)} te mandó una foto`,
    body: caption ? `“${caption}”` : 'Toca para verla',
    data: { kind: 'photo' },
  });
}

export async function deleteInstantPhoto(coupleId: string, photo: InstantPhoto): Promise<void> {
  if (photo.deleteToken && cloudinaryEnabled()) {
    // Si falla en Cloudinary (el token caduca), igual quitamos el doc para no dejarlo visible
    await deleteImage(photo.deleteToken).catch(() => undefined);
  }
  await deleteDoc(doc(db, 'couples', coupleId, 'instant_photos', photo.id));
}

/** Pasa a Cloudinary las fotos viejas guardadas en base64. Devuelve cuántas migró. */
export async function migrateBase64Photos(coupleId: string): Promise<number> {
  if (!cloudinaryEnabled()) throw new Error('Primero configura Cloudinary.');
  let migrated = 0;
  // De 2 en 2: cada foto vieja pesa ~1 MB y bajarlas todas juntas traba la app
  for (let round = 0; round < 200; round += 1) {
    const snap = await getDocs(
      query(subCol(coupleId, 'instant_photos'), where('imageUrl', '>=', 'data:'), where('imageUrl', '<', 'data;'), limit(2)),
    );
    if (snap.empty) break;
    for (const d of snap.docs) {
      const image = await uploadImageFromDataUri(d.data().imageUrl as string);
      await updateDoc(d.ref, {
        imageUrl: image.url,
        imageWidth: image.width,
        imageHeight: image.height,
        publicId: image.publicId,
        deleteToken: image.deleteToken,
      });
      migrated += 1;
    }
  }
  return migrated;
}

export const PHOTOS_PAGE = 30;

export function subscribePhotos(
  coupleId: string,
  onData: (photos: InstantPhoto[]) => void,
  onError: ErrorHandler = logError('fotos'),
  max = PHOTOS_PAGE,
): Unsubscribe {
  const q = query(subCol(coupleId, 'instant_photos'), orderBy('createdAt', 'desc'), limit(max));
  return onSnapshot(q, (snap) => onData(snap.docs.map((d) => mapDoc<InstantPhoto>(d))), onError);
}

/**
 * Fotos llegadas después de `sinceMs` (para el contador de no leídas). Solo
 * baja las nuevas, nunca la galería entera.
 */
export function subscribePhotosSince(
  coupleId: string,
  sinceMs: number,
  onData: (photos: InstantPhoto[]) => void,
  onError: ErrorHandler = logError('fotos nuevas'),
): Unsubscribe {
  const q = query(
    subCol(coupleId, 'instant_photos'),
    where('createdAt', '>', Timestamp.fromMillis(sinceMs)),
    orderBy('createdAt', 'desc'),
    limit(10),
  );
  return onSnapshot(q, (snap) => onData(snap.docs.map((d) => mapDoc<InstantPhoto>(d))), onError);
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
  const { coupleId, photo, user, partner, emoji } = params;
  const current = photo.reactions ?? {};
  const removing = current[user.uid] === emoji;
  // El mapa se reemplaza entero: se conserva la reacción de la pareja
  const next: Record<string, string> = { ...current };
  if (removing) delete next[user.uid];
  else next[user.uid] = emoji;
  await updateDoc(doc(db, 'couples', coupleId, 'instant_photos', photo.id), { reactions: next });

  if (!removing && photo.senderId !== user.uid) {
    void sendPushNotification(partner?.pushToken, {
      title: `${emoji} ${firstName(user.displayName)} reaccionó a tu foto`,
      body: photo.caption ? `“${photo.caption}”` : 'Toca para verla',
      data: { kind: 'photo', action: 'reaction' },
    });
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
  await addDoc(subCol(coupleId, 'pokes'), {
    senderId: sender.uid,
    receiverId: receiver.uid,
    type,
    message,
    createdAt: serverTimestamp(),
  });
  const name = firstName(sender.displayName);
  const arrived = message === ARRIVED_MESSAGE;
  await sendPushNotification(receiver.pushToken, {
    title: arrived ? `🏠 ${name} llegó a casa` : type === 'buzz' ? `⚡ ${name} te mandó un zumbido` : `💌 ${name} te mandó un toque`,
    body: arrived ? '¡Ya está en casa, sana y salva! 💕' : message,
    data: { kind: 'poke', type },
    channel: arrived ? 'arrived' : type === 'buzz' ? 'buzz' : 'default',
  });
}

/** "Llegué a casa": toque con vibración larga e intensa en el teléfono de la pareja. */
export function sendArrivedHome(params: { coupleId: string; sender: UserDoc; receiver: UserDoc }): Promise<void> {
  return sendPoke({ ...params, type: 'buzz', message: ARRIVED_MESSAGE });
}

/**
 * Escucha los últimos toques. `added` contiene los recién llegados
 * (vacío en la primera carga, marcada con `isInitial`).
 */
export function subscribePokes(
  coupleId: string,
  onData: (all: Poke[], added: Poke[], isInitial: boolean) => void,
  onError: ErrorHandler = logError('toques'),
): Unsubscribe {
  let first = true;
  const q = query(subCol(coupleId, 'pokes'), orderBy('createdAt', 'desc'), limit(30));
  return onSnapshot(
    q,
    (snap) => {
      const all = snap.docs.map((d) => mapDoc<Poke>(d));
      const added = first
        ? []
        : snap
            .docChanges()
            .filter((c) => c.type === 'added' && !c.doc.metadata.hasPendingWrites)
            .map((c) => mapDoc<Poke>(c.doc));
      onData(all, added, first);
      first = false;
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
  return sendPushNotification(partner?.pushToken, {
    title: `${emoji} ${firstName(sender.displayName)} ${title}`,
    body,
    data: { kind },
  });
}

/**
 * Escucha los últimos documentos de una subcolección y avisa de los nuevos
 * (no los que ya estaban al abrir la app).
 */
export function subscribeNewDocs<T extends { id: string }>(
  coupleId: string,
  collectionName: 'instant_photos' | 'calendar_events',
  onAdded: (added: T[]) => void,
  onError: ErrorHandler = logError(collectionName),
): Unsubscribe {
  // Solo lo reciente (margen de 5 min por si el reloj del teléfono va adelantado):
  // no descarga documentos viejos al abrir la app. La primera carga se ignora.
  let first = true;
  const q = query(
    subCol(coupleId, collectionName),
    where('createdAt', '>', Timestamp.fromMillis(Date.now() - 5 * 60_000)),
    orderBy('createdAt', 'desc'),
    limit(5),
  );
  return onSnapshot(
    q,
    (snap) => {
      if (first) {
        first = false;
        return;
      }
      const added = snap
        .docChanges()
        .filter((c) => c.type === 'added' && !c.doc.metadata.hasPendingWrites)
        .map((c) => mapDoc<T>(c.doc));
      if (added.length) onAdded(added);
    },
    onError,
  );
}
