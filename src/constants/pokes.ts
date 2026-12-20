export interface PresetPoke {
  key: string;
  emoji: string;
  message: string;
}

export const PRESET_POKES: PresetPoke[] = [
  { key: 'miss_you', emoji: '❤️', message: 'Te extraño' },
  { key: 'ate', emoji: '🍜', message: '¿Ya comiste?' },
  { key: 'hug', emoji: '🤗', message: 'Quiero un abrazo' },
  { key: 'call', emoji: '📞', message: 'Llámame' },
  { key: 'thinking', emoji: '💭', message: 'Pensando en ti' },
  { key: 'kiss', emoji: '💋', message: '¡Un besito!' },
];

export const AVATAR_TAP_MESSAGE = '👆 Toc, toc… ¡te estoy pensando!';
export const BUZZ_MESSAGE = '⚡ ¡Bzzz! Zumbido rápido';
export const CUSTOM_MESSAGE_MAX = 120;
export const ARRIVED_MESSAGE = '🏠 ¡Llegué a casa!';
/** "Estoy afuera": suena como alarma en el teléfono de la pareja y se repite hasta que conteste. */
export const OUTSIDE_MESSAGE = '🚪 ¡Estoy afuera!';
export const OUTSIDE_ACK_MESSAGE = '🏃 ¡Ya voy!';
/** Cada cuánto se repite el aviso y cuántas veces como máximo (10 × 30 s = 5 min). */
export const OUTSIDE_REPEAT_MS = 30_000;
export const OUTSIDE_MAX_ATTEMPTS = 10;
/** Un "estoy afuera" sin contestar se sigue mostrando a la pareja durante este tiempo. */
export const OUTSIDE_PENDING_MS = 6 * 60_000;
