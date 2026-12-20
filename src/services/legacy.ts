/**
 * Firebase ya no es la base principal. Se usa para dos cosas:
 *  1. Traer una sola vez los datos de antes (ánimos, calendario, fotos, toques).
 *  2. Guardar una copia de seguridad diaria de lo que hay en Supabase.
 * Nada aquí bloquea la app: si Firebase falla (o se acaba su cuota), se reintenta otro día.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  type Auth,
  GoogleAuthProvider,
  getAuth,
  getReactNativePersistence,
  initializeAuth,
  signInWithCredential,
  signOut,
} from 'firebase/auth';
import {
  type DocumentData,
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { withTimeout } from '../config/cloudinary';
import { firebaseConfig } from '../config/firebaseConfig';
import type { CoupleDoc } from '../types';
import { supabase } from './supabase';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

function createAuth(): Auth {
  try {
    return initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) });
  } catch {
    return getAuth(app); // Fast Refresh: ya estaba inicializado
  }
}

const auth = createAuth();
const db = getFirestore(app);

const warn = (scope: string) => (e: Error) => console.warn(`[Nosotros] ${scope}:`, e.message);

/** Abre también la sesión de Firebase con el mismo token de Google. */
export function signInLegacy(idToken: string): void {
  signInWithCredential(auth, GoogleAuthProvider.credential(idToken)).catch(warn('firebase (sesión)'));
}

export function signOutLegacy(): Promise<void> {
  return signOut(auth).catch(() => undefined);
}

const iso = (v: unknown): string | null => {
  const t = v as { toDate?: () => Date } | null | undefined;
  return t?.toDate ? t.toDate().toISOString() : null;
};

async function oldUserDoc(): Promise<DocumentData | null> {
  const user = auth.currentUser;
  if (!user) return null;
  const snap = await withTimeout(getDoc(doc(db, 'users', user.uid)), 20_000, 'Firebase no respondió.');
  return snap.exists() ? snap.data() : null;
}

/** Copia a mi perfil nuevo el avatar y el estado de ánimo que tenía antes (si aún no tengo). */
export async function copyLegacyProfile(uid: string): Promise<void> {
  const key = `nosotros.legacyProfile.${uid}`;
  try {
    if (await AsyncStorage.getItem(key)) return;
    const old = await oldUserDoc();
    if (old) {
      const { data: mine } = await supabase.from('profiles').select('avatar_id').eq('id', uid).maybeSingle();
      if (mine && !mine.avatar_id && old.avatarId) {
        await supabase
          .from('profiles')
          .update({
            avatar_id: String(old.avatarId).slice(0, 24),
            current_mood: old.currentMood ?? 'happy',
            mood_text: String(old.moodText ?? '').slice(0, 80),
          })
          .eq('id', uid);
      }
    }
    if (auth.currentUser) await AsyncStorage.setItem(key, '1');
  } catch (e) {
    warn('perfil de antes')(e as Error);
  }
}

const CATEGORIES = ['date', 'intimacy', 'period', 'habit', 'other'];
const MOODS = ['happy', 'in_love', 'excited', 'calm', 'missing', 'tired', 'hungry', 'bored', 'sad', 'stressed', 'angry', 'sick'];
const POKE_TYPES = ['preset', 'buzz', 'custom'];

/**
 * Trae los datos de la pareja de Firebase a la pareja nueva de Supabase.
 * Corre una sola vez (Supabase lo impide si ya se hizo). Devuelve cuántos registros trajo.
 */
export async function importLegacyIfNeeded(couple: CoupleDoc): Promise<number> {
  if (couple.importedAt || !couple.user2Id) return 0;
  const key = `nosotros.imported.${couple.coupleId}`;
  if (await AsyncStorage.getItem(key)) return 0;
  const me = auth.currentUser;
  if (!me) return 0;

  const old = await oldUserDoc();
  const oldCoupleId = old?.coupleId as string | undefined;
  if (!oldCoupleId) {
    await AsyncStorage.setItem(key, 'sin datos');
    return 0;
  }

  const read = (name: string) =>
    withTimeout(getDocs(collection(db, 'couples', oldCoupleId, name)), 45_000, 'Firebase no respondió.');
  const [coupleSnap, moods, events, photos, pokes] = await Promise.all([
    withTimeout(getDoc(doc(db, 'couples', oldCoupleId)), 20_000, 'Firebase no respondió.'),
    read('mood_history'),
    read('calendar_events'),
    read('instant_photos'),
    read('pokes'),
  ]);
  const who = (id: unknown) => (id === me.uid ? 'me' : 'partner');

  const data = {
    anniversary_date: iso(coupleSnap.data()?.anniversaryDate) ?? undefined,
    moods: moods.docs
      .map((d) => d.data())
      .filter((m) => MOODS.includes(m.mood))
      .map((m) => ({ who: who(m.userId), mood: m.mood, text: m.text ?? '', created_at: iso(m.createdAt) })),
    events: events.docs
      .map((d) => d.data())
      .filter((e) => CATEGORIES.includes(e.category) && /^\d{4}-\d{2}-\d{2}$/.test(e.date ?? ''))
      .map((e) => ({
        who: who(e.createdBy),
        category: e.category,
        title: e.title ?? '',
        date: e.date,
        notes: e.notes ?? '',
        reminder: !!e.reminder,
        time: /^[0-2]\d:[0-5]\d$/.test(e.time ?? '') ? e.time : '',
        created_at: iso(e.createdAt),
      })),
    // Solo las que ya están en Cloudinary (las viejas en base64 no caben en la base nueva)
    photos: photos.docs
      .map((d) => d.data())
      .filter((p) => typeof p.imageUrl === 'string' && p.imageUrl.startsWith('https://res.cloudinary.com/'))
      .map((p) => ({
        who: who(p.senderId),
        image_url: p.imageUrl,
        image_width: p.imageWidth ?? '',
        image_height: p.imageHeight ?? '',
        public_id: p.publicId ?? null,
        caption: p.caption ?? '',
        created_at: iso(p.createdAt),
      })),
    pokes: pokes.docs
      .map((d) => d.data())
      .filter((p) => POKE_TYPES.includes(p.type))
      .map((p) => ({ who: who(p.senderId), type: p.type, message: p.message ?? '', created_at: iso(p.createdAt) })),
  };

  const { data: count, error } = await supabase.rpc('import_legacy', { data });
  if (error) {
    // La pareja ya lo hizo desde su teléfono: no es un problema
    if (error.message.includes('ya se importaron')) {
      await AsyncStorage.setItem(key, 'pareja');
      return 0;
    }
    throw new Error(error.message);
  }
  await AsyncStorage.setItem(key, new Date().toISOString());
  return (count as number) ?? 0;
}

// ─── Copia de seguridad diaria ─────────────────────────────────────────────

const DAY_MS = 86_400_000;
const BACKUP_TABLES = ['calendar_events', 'instant_photos', 'mood_history', 'pokes'] as const;

/**
 * Una vez al día copia a Firebase lo que cambió en Supabase desde la última copia.
 * Son pocas escrituras (solo lo nuevo), muy lejos del límite gratis de Firebase.
 */
export async function backupIfDue(couple: CoupleDoc): Promise<void> {
  const me = auth.currentUser;
  if (!me || !couple.user2Id) return;
  const key = `nosotros.backup.${couple.coupleId}`;
  const last = Number((await AsyncStorage.getItem(key)) ?? 0);
  if (Date.now() - last < DAY_MS) return;

  const startedAt = new Date();
  const since = new Date(last).toISOString();
  const root = doc(db, 'backups', couple.coupleId);

  // Mi uid de Firebase queda registrado como dueño de la copia
  await withTimeout(
    setDoc(root, { members: arrayUnion(me.uid), updatedAt: startedAt.toISOString() }, { merge: true }),
    30_000,
    'Firebase no respondió.',
  );

  const writes: { path: string[]; data: Record<string, unknown> }[] = [];

  const { data: coupleRow } = await supabase.from('couples').select('*').eq('id', couple.coupleId).maybeSingle();
  if (coupleRow) writes.push({ path: ['meta', 'couple'], data: coupleRow });
  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, display_name, email, avatar_id, current_mood, mood_text, mood_updated_at, couple_id')
    .eq('couple_id', couple.coupleId);
  for (const p of profiles ?? []) writes.push({ path: ['profiles', p.id], data: p });

  for (const table of BACKUP_TABLES) {
    const stamp = table === 'mood_history' || table === 'pokes' ? 'created_at' : 'updated_at';
    const { data: rows, error } = await supabase
      .from(table)
      .select('*')
      .eq('couple_id', couple.coupleId)
      .gt(stamp, since)
      .order(stamp, { ascending: true })
      .limit(2000);
    if (error) throw new Error(error.message);
    for (const r of rows ?? []) writes.push({ path: [table, r.id], data: r });
  }

  for (let i = 0; i < writes.length; i += 400) {
    const batch = writeBatch(db);
    for (const w of writes.slice(i, i + 400)) {
      batch.set(doc(db, 'backups', couple.coupleId, ...(w.path as [string, string])), w.data);
    }
    await withTimeout(batch.commit(), 60_000, 'Firebase no respondió.');
  }
  await AsyncStorage.setItem(key, String(startedAt.getTime()));
}
