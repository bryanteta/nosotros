import type { MoodKey } from '../types';

export interface MoodDef {
  key: MoodKey;
  label: string;
  emoji: string;
  /** Frase para notificaciones: "Ana {phrase}" */
  phrase: string;
}

export const MOODS: Record<MoodKey, MoodDef> = {
  happy: { key: 'happy', label: 'Feliz', emoji: '😊', phrase: 'se siente feliz' },
  in_love: { key: 'in_love', label: 'Enamorada/o', emoji: '🥰', phrase: 'está llena de amor' },
  excited: { key: 'excited', label: 'Emoción', emoji: '🤩', phrase: 'no cabe de la emoción' },
  calm: { key: 'calm', label: 'En paz', emoji: '😌', phrase: 'se siente en paz' },
  missing: { key: 'missing', label: 'Te extraño', emoji: '🥺', phrase: 'te extraña mucho' },
  tired: { key: 'tired', label: 'Cansancio', emoji: '😴', phrase: 'tiene mucho sueño' },
  hungry: { key: 'hungry', label: 'Con hambre', emoji: '🍕', phrase: 'tiene hambre' },
  bored: { key: 'bored', label: 'Aburrimiento', emoji: '🙄', phrase: 'se está aburriendo' },
  sad: { key: 'sad', label: 'Triste', emoji: '😢', phrase: 'se siente triste' },
  stressed: { key: 'stressed', label: 'Estrés', emoji: '😰', phrase: 'tiene mucho estrés' },
  angry: { key: 'angry', label: 'Enojo', emoji: '😤', phrase: 'está de malas' },
  sick: { key: 'sick', label: 'Enferma/o', emoji: '🤒', phrase: 'se siente mal' },
};

export const MOOD_ORDER: MoodKey[] = [
  'happy',
  'in_love',
  'excited',
  'calm',
  'missing',
  'tired',
  'hungry',
  'bored',
  'sad',
  'stressed',
  'angry',
  'sick',
];

export const MOOD_TEXT_MAX = 80;

export function isMoodKey(value: unknown): value is MoodKey {
  return typeof value === 'string' && value in MOODS;
}

/** Devuelve el estado o "Feliz" si llega uno desconocido (p. ej. de una versión más nueva). */
export function getMood(value: unknown): MoodDef {
  return isMoodKey(value) ? MOODS[value] : MOODS.happy;
}
