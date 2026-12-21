import type { Timestamp } from '../utils/ts';

export type MoodKey =
  | 'happy'
  | 'in_love'
  | 'excited'
  | 'calm'
  | 'missing'
  | 'tired'
  | 'hungry'
  | 'bored'
  | 'sad'
  | 'stressed'
  | 'angry'
  | 'sick';
export type EventCategory = 'date' | 'intimacy' | 'period' | 'habit' | 'other';
export type PokeType = 'preset' | 'buzz' | 'custom';
export type ThemeMode = 'light' | 'dark';

export interface UserDoc {
  uid: string;
  displayName: string;
  email: string;
  photoURL: string;
  coupleId: string | null;
  avatarId: string;
  currentMood: MoodKey;
  moodText: string;
  moodUpdatedAt: Timestamp | null;
  pushToken: string;
  /** Qué muestran sus notificaciones (null = nunca lo eligió) */
  notificationPrivacy?: 'full' | 'sender' | 'generic' | null;
  /** Protección de capturas elegida por esta persona (se aplica a la pareja también) */
  captureProtection?: 'allow' | 'chat' | 'photos' | 'all' | null;
  /** Última vez que abrió la pestaña de Toques / Fotos (para los no leídos) */
  seenPokesAt?: Timestamp | null;
  seenPhotosAt?: Timestamp | null;
}

export interface CoupleDoc {
  coupleId: string;
  inviteCode: string;
  user1Id: string;
  user2Id: string | null;
  anniversaryDate: Timestamp | null;
  /** Cuándo se trajeron los datos de Firebase (null = aún no) */
  importedAt?: Timestamp | null;
  createdAt: Timestamp | null;
}

export interface MoodHistoryEntry {
  id: string;
  userId: string;
  mood: MoodKey;
  text: string;
  createdAt: Timestamp | null;
}

export interface CalendarEventInput {
  category: EventCategory;
  title: string;
  /** YYYY-MM-DD */
  date: string;
  notes: string;
  /** Avisar en los dos teléfonos ese día */
  reminder?: boolean;
  /** Hora del aviso "HH:mm" (vacío = 09:00) */
  time?: string;
}

export interface CalendarEvent extends CalendarEventInput {
  id: string;
  createdBy: string;
  createdAt: Timestamp | null;
}

export interface InstantPhoto {
  id: string;
  senderId: string;
  /** URL de Cloudinary */
  imageUrl: string;
  imageWidth?: number;
  imageHeight?: number;
  publicId?: string;
  deleteToken?: string | null;
  caption: string;
  /** { [uid]: emoji } */
  reactions?: Record<string, string>;
  createdAt: Timestamp | null;
}

export interface Poke {
  id: string;
  senderId: string;
  receiverId: string;
  type: PokeType;
  message: string;
  createdAt: Timestamp | null;
}
