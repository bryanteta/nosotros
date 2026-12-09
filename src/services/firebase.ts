import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  type Auth,
  type User,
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
    await updateDoc(r, base);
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

export function savePushToken(uid: string, token: string): Promise<void> {
  return updateDoc(userRef(uid), { pushToken: token });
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

async function uniqueInviteCode(): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const code = generateInviteCode();
    const clash = await getDocs(
      query(couplesCol(), where('inviteCode', '==', code), where('user2Id', '==', null), limit(1)),
    );
    if (clash.empty) return code;
  }
  throw new Error('No se pudo generar un código único. Inténtalo de nuevo.');
}

/** Devuelve (o crea) el documento de pareja "pendiente" del usuario con su código de invitación. */
export async function getOrCreatePendingCouple(uid: string): Promise<string> {
  const existing = await getDocs(
    query(couplesCol(), where('user1Id', '==', uid), where('user2Id', '==', null), limit(1)),
  );
  if (!existing.empty) return existing.docs[0].id;

  const code = await uniqueInviteCode();
  const r = doc(couplesCol());
  await setDoc(r, {
    coupleId: r.id,
    inviteCode: code,
    user1Id: uid,
    user2Id: null,
    anniversaryDate: null,
    createdAt: serverTimestamp(),
  });
  return r.id;
}

/** Se une a la pareja dueña del código. La otra persona se entera en tiempo real. */
export async function linkWithCode(uid: string, rawCode: string): Promise<string> {
  const code = normalizeInviteCode(rawCode);
  if (code.length !== 6) throw new Error('El código debe tener 6 caracteres.');

  const found = await getDocs(
    query(couplesCol(), where('inviteCode', '==', code), where('user2Id', '==', null), limit(1)),
  );
  if (found.empty) throw new Error('No encontramos ese código o ya fue usado.');
  const target = found.docs[0];
  if (target.data().user1Id === uid) throw new Error('Ese es tu propio código. Compártelo con tu pareja.');

  await runTransaction(db, async (tx) => {
    const fresh = await tx.get(target.ref);
    if (!fresh.exists() || fresh.data().user2Id) throw new Error('Este código ya fue usado.');
    tx.update(target.ref, { user2Id: uid });
    tx.update(userRef(uid), { coupleId: target.id });
  });

  // Limpia el código pendiente propio, que ya no se usará.
  const mine = await getDocs(query(couplesCol(), where('user1Id', '==', uid), where('user2Id', '==', null)));
  await Promise.all(mine.docs.filter((d) => d.id !== target.id).map((d) => deleteDoc(d.ref)));
  return target.id;
}

/** Quien creó el código confirma la vinculación al ver que su pareja se unió. */
export function claimCouple(uid: string, coupleId: string): Promise<void> {
  return updateDoc(userRef(uid), { coupleId });
}

export function clearCoupleId(uid: string): Promise<void> {
  return updateDoc(userRef(uid), { coupleId: null });
}

export async function unlinkCouple(uid: string, coupleId: string): Promise<void> {
  const batch = writeBatch(db);
  batch.update(userRef(uid), { coupleId: null });
  batch.delete(coupleRef(coupleId));
  await batch.commit();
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
  const batch = writeBatch(db);
  batch.update(userRef(user.uid), { currentMood: mood, moodText: text, moodUpdatedAt: serverTimestamp() });
  batch.set(doc(subCol(coupleId, 'mood_history')), {
    userId: user.uid,
    mood,
    text,
    createdAt: serverTimestamp(),
  });
  await batch.commit();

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
    createdAt: serverTimestamp(),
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

/**
 * Comprime la foto y la devuelve como data URI (base64) para guardarla
 * directamente en Firestore: no requiere Firebase Storage ni plan de pago.
 */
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
  const caption = params.caption.trim();
  const imageUrl = await compressToDataUri(localUri);

  await addDoc(subCol(coupleId, 'instant_photos'), {
    senderId: sender.uid,
    imageUrl,
    caption,
    createdAt: serverTimestamp(),
  });

  await sendPushNotification(partner?.pushToken, {
    title: `📸 ${firstName(sender.displayName)} te mandó una foto`,
    body: caption ? `“${caption}”` : 'Toca para verla',
    data: { kind: 'photo' },
  });
}

export function subscribePhotos(
  coupleId: string,
  onData: (photos: InstantPhoto[]) => void,
  onError: ErrorHandler = logError('fotos'),
): Unsubscribe {
  const q = query(subCol(coupleId, 'instant_photos'), orderBy('createdAt', 'desc'), limit(30));
  return onSnapshot(q, (snap) => onData(snap.docs.map((d) => mapDoc<InstantPhoto>(d))), onError);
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

export type ActivityKind = 'event_added' | 'event_deleted' | 'anniversary' | 'avatar';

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
  let first = true;
  const q = query(subCol(coupleId, collectionName), orderBy('createdAt', 'desc'), limit(3));
  return onSnapshot(
    q,
    (snap) => {
      if (!first) {
        const added = snap
          .docChanges()
          .filter((c) => c.type === 'added' && !c.doc.metadata.hasPendingWrites)
          .map((c) => mapDoc<T>(c.doc));
        if (added.length) onAdded(added);
      }
      first = false;
    },
    onError,
  );
}
