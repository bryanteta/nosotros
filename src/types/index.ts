import type { Timestamp } from 'firebase/firestore';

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
}

export interface CoupleDoc {
  coupleId: string;
  inviteCode: string;
  user1Id: string;
  user2Id: string | null;
  anniversaryDate: Timestamp | null;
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
}

export interface CalendarEvent extends CalendarEventInput {
  id: string;
  createdBy: string;
  createdAt: Timestamp | null;
}

export interface InstantPhoto {
  id: string;
  senderId: string;
  /** URL de Cloudinary, o data URI en las fotos viejas */
  imageUrl: string;
  imageWidth?: number;
  imageHeight?: number;
  publicId?: string;
  deleteToken?: string | null;
  caption: string;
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
