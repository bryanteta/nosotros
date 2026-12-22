/** Qué se ofrece a la pareja al ver un estado. Nunca se envía solo: siempre hay que tocarlo. */
export type StatusReply = { kind: 'poke'; label: string; emoji: string; message: string } | { kind: 'chispa'; label: string; emoji: string };

export interface StatusPreset {
  key: string;
  emoji: string;
  label: string;
  reply?: StatusReply;
}

export const STATUS_PRESETS: StatusPreset[] = [
  { key: 'cuddles', emoji: '🥰', label: 'Quiero mimos', reply: { kind: 'poke', label: 'Enviar abrazo', emoji: '🤗', message: '🤗 Te mando un abrazo' } },
  { key: 'missing', emoji: '❤️', label: 'Te extraño', reply: { kind: 'poke', label: 'Yo también', emoji: '❤️', message: '❤️ Yo también te extraño' } },
  { key: 'talk', emoji: '🥺', label: 'Necesito hablar', reply: { kind: 'poke', label: 'Estoy aquí', emoji: '🫶', message: '🫶 Estoy aquí para ti' } },
  { key: 'sleep', emoji: '😴', label: 'Voy a dormir', reply: { kind: 'poke', label: 'Buenas noches', emoji: '🌙', message: '🌙 Buenas noches, descansa' } },
  { key: 'busy', emoji: '💼', label: 'Estoy ocupado' },
  { key: 'company', emoji: '🫂', label: 'Necesito compañía' },
  { key: 'happy', emoji: '😊', label: 'Estoy feliz' },
  { key: 'bad_day', emoji: '😔', label: 'No ha sido mi día' },
  { key: 'spark', emoji: '🔥', label: 'Modo Chispa', reply: { kind: 'chispa', label: 'Abrir Chispa', emoji: '🔥' } },
  { key: 'hungry', emoji: '🍕', label: 'Tengo hambre' },
  { key: 'playing', emoji: '🎮', label: 'Estoy jugando' },
  { key: 'thinking', emoji: '💭', label: 'Pensando en ti' },
];

export const STATUS_EMOJIS = [
  '🥰', '❤️', '🥺', '😴', '💼', '🫂', '😊', '😔', '🔥', '🍕', '🎮', '💭',
  '😍', '😘', '🤗', '😂', '😎', '🤒', '😤', '😭', '🥱', '🤯', '🙃', '😌',
  '✨', '🎉', '🌙', '☀️', '🌧️', '☕', '🍿', '🎧', '📚', '💪', '🚗', '✈️',
  '🏠', '🛁', '🐶', '🐱', '🌸', '🎶',
];

export const STATUS_TEXT_MAX = 60;

/** Minutos; null = hasta quitarlo */
export const STATUS_DURATIONS: { minutes: number | null; label: string }[] = [
  { minutes: 30, label: '30 min' },
  { minutes: 60, label: '1 hora' },
  { minutes: 240, label: '4 horas' },
  { minutes: 480, label: '8 horas' },
  { minutes: 1440, label: '24 horas' },
  { minutes: null, label: 'Hasta quitarlo' },
];
/** Editar sin mover el vencimiento */
export const KEEP_EXPIRY = 0;
