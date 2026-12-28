/**
 * Copia local del chat en el teléfono: últimos mensajes (para verlos sin
 * conexión), cola de salida y borradores. Separado por usuario y pareja, y
 * borrado al cerrar sesión o desvincularse (clearChatStorage).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ChatMessage, ChatOutboxItem } from '../types/chat';

const PREFIX = 'nosotros.chat.';
const key = (kind: 'cache' | 'outbox' | 'draft', uid: string, coupleId: string) => `${PREFIX}${kind}.${uid}.${coupleId}`;

const CACHE_LIMIT = 80;

async function readJson<T>(k: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(k);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function loadCachedMessages(uid: string, coupleId: string): Promise<ChatMessage[]> {
  return readJson<ChatMessage[]>(key('cache', uid, coupleId), []);
}

export async function saveCachedMessages(uid: string, coupleId: string, messages: ChatMessage[]): Promise<void> {
  // Solo los confirmados: los pendientes viven en la cola de salida
  const confirmed: ChatMessage[] = [];
  for (const m of messages) {
    if (confirmed.length === CACHE_LIMIT) break;
    if (m.status === 'sent' && !m.expiresAt && !m.media?.once) confirmed.push(m);
  }
  await AsyncStorage.setItem(key('cache', uid, coupleId), JSON.stringify(confirmed)).catch(() => undefined);
}

export function loadOutbox(uid: string, coupleId: string): Promise<ChatOutboxItem[]> {
  return readJson<ChatOutboxItem[]>(key('outbox', uid, coupleId), []);
}

export async function saveOutbox(uid: string, coupleId: string, items: ChatOutboxItem[]): Promise<void> {
  const k = key('outbox', uid, coupleId);
  await (items.length ? AsyncStorage.setItem(k, JSON.stringify(items)) : AsyncStorage.removeItem(k)).catch(() => undefined);
}

export function loadDraft(uid: string, coupleId: string): Promise<string> {
  return readJson<string>(key('draft', uid, coupleId), '');
}

export async function saveDraft(uid: string, coupleId: string, text: string): Promise<void> {
  const k = key('draft', uid, coupleId);
  await (text ? AsyncStorage.setItem(k, JSON.stringify(text)) : AsyncStorage.removeItem(k)).catch(() => undefined);
}

/** Borra todo lo del chat guardado en este teléfono (cerrar sesión, desvincular, borrar cuenta). */
export async function clearChatStorage(): Promise<void> {
  try {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(PREFIX));
    if (keys.length) await AsyncStorage.multiRemove(keys);
  } catch {
    // nada que limpiar
  }
}
